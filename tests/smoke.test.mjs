import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

function createDomStub() {
  class StubNode {
    constructor(nodeType) {
      this.nodeType = nodeType;
      this.childNodes = [];
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    appendChild(child) {
      this.childNodes.push(child);
      return child;
    }
  }

  class StubText extends StubNode {
    constructor(text) {
      super(3);
      this.textContent = text;
    }
  }

  class StubFragment extends StubNode {
    constructor() {
      super(11);
    }
  }

  class StubElement extends StubNode {
    constructor(tagName, namespaceURI = null) {
      super(1);
      this.tagName = tagName;
      this.namespaceURI = namespaceURI;
      this.attributes = new Map();
      this.events = new Map();
      this.style = {};
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    addEventListener(type, fn) {
      this.events.set(type, fn);
    }
  }

  return {
    Node: StubNode,
    document: {
      body: new StubElement("body"),
      querySelector: () => null,
      createDocumentFragment: () => new StubFragment(),
      createTextNode: (text) => new StubText(text),
      createElement: (tag) => new StubElement(tag),
      createElementNS: (ns, tag) => new StubElement(tag, ns),
    },
  };
}

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

test("routeUtils: normalization, slugs, and path containment", async () => {
  const {
    assertContainedPath,
    normalizeRoutePath,
    routePathToSlug,
  } = await import("../build/backend/libs/routeUtils.js");

  assert.equal(normalizeRoutePath("/"), "/");
  assert.equal(normalizeRoutePath("about/"), "/about");
  assert.equal(normalizeRoutePath("/blog/my-post"), "/blog/my-post");
  assert.equal(routePathToSlug("/"), "index");
  assert.equal(routePathToSlug("/blog/my-post"), "blog/my-post");

  assert.throws(() => normalizeRoutePath(""));
  assert.throws(() => normalizeRoutePath("/index"));
  assert.throws(() => normalizeRoutePath("../secret"));
  assert.throws(() => normalizeRoutePath("/components"));
  assert.throws(() => normalizeRoutePath("/blog/assets"));

  assert.equal(
    assertContainedPath("/tmp/gardener-base", "/tmp/gardener-base/a/b"),
    path.resolve("/tmp/gardener-base/a/b")
  );
  assert.throws(() =>
    assertContainedPath("/tmp/gardener-base", "/tmp/gardener-base/../escape")
  );
});

test("gardener.js: XML parsing and null-safe dev config", async () => {
  const stub = createDomStub();
  const prevNode = globalThis.Node;
  const prevDocument = globalThis.document;
  globalThis.Node = stub.Node;
  globalThis.document = stub.document;

  try {
    const { mode } = await import("../src/frontend/static/gardenerConfig.js");
    assert.equal(mode, "prod");

    const { gardener } = await import("../src/frontend/static/gardener.js");
    const onClick = () => {};
    const el = gardener`
      <div class="card" onclick=${onClick}>
        <span>Hello &amp; ${"World"}</span>
        <svg viewBox="0 0 10 10"><path d="M0 0" /></svg>
      </div>
    `;

    assert.equal(el.tagName, "div");
    assert.equal(el.getAttribute("class"), "card");
    assert.equal(el.events.get("click"), onClick);
    assert.equal(el.childNodes.length, 2);

    const span = el.childNodes[0];
    assert.equal(span.tagName, "span");
    assert.equal(
      span.childNodes.map((n) => n.textContent).join(""),
      "Hello & World"
    );

    const svg = el.childNodes[1];
    assert.equal(svg.tagName, "svg");
    assert.equal(svg.namespaceURI, "http://www.w3.org/2000/svg");
    assert.equal(svg.childNodes[0].tagName, "path");
  } finally {
    globalThis.Node = prevNode;
    globalThis.document = prevDocument;
  }
});

test("build output contains production artifacts without dev files", async () => {
  const buildDir = path.join(rootDir, "build");
  assert.equal(await exists(path.join(buildDir, "backend", "server.js")), true);
  assert.equal(
    await exists(path.join(buildDir, "frontend", "static", "bundle", "index.js")),
    true
  );
  assert.equal(
    await exists(path.join(buildDir, "frontend", "static", "style.css")),
    true
  );
  assert.equal(
    await exists(path.join(buildDir, "frontend", "static", "gardenerDev.js")),
    false
  );
  assert.equal(
    await exists(path.join(buildDir, "frontend", "static", "gardenerConfig.js")),
    false
  );
  assert.equal(
    await exists(path.join(buildDir, "frontend", "static", "global.js")),
    false
  );
  assert.equal(
    await exists(path.join(buildDir, "frontend", "routes", "index", "index.js")),
    false
  );
});
