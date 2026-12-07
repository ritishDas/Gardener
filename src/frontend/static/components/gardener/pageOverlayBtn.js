import { gardener, fetchElement, appendElement } from "../../gardener.js";
import { gardenerError } from "./errorBox.js";

const body = fetchElement("body");

function opnPagedialog(btn = true) {
  const existing = document.querySelector(".addpageform");
  if (existing) existing.remove();
  if (!btn) return;

  const dialog = gardener({
    t: "form",
    cn: [
      "addpageform",
      "fixed",
      "left-2/5",
      "bg-gray-200",
      "rounded-lg",
      "top-2/5",
      "flex",
      "flex-col",
      "p-5",
      "gap-2",
      "z-50",
    ],
    events: {
      submit: async (e) => {
        try {
          e.preventDefault();
          const data = new FormData(e.target);
          const input = Object.fromEntries(data.entries());

          const res = await fetch("/addpage", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify(input),
          });
          const payload = await res.json();

          if (!res.ok || !payload.success) {
            throw new Error(payload.msg || "Failed to add page");
          }

          opnPagedialog(false);
          window.location.href = payload.routePath || `/${String(input.page).replace(/^\/+/, "")}`;
        } catch (err) {
          console.error(err);
          gardenerError(err.message || "Failed to add page");
        }
      },
    },
    children: [
      {
        t: "label",
        txt: "ENTER PATH FOR NEW PAGE",
      },
      {
        t: "input",
        attr: { name: "page", placeholder: "/about" },
        cn: ["pathinput", "bg-white", "p-2", "rounded"],
      },
      {
        t: "div",
        cn: ["flex", "gap-2", "mt-2"],
        children: [
          {
            t: "button",
            attr: { type: "submit" },
            cn: ["px-3", "py-1", "bg-blue-500", "text-white", "rounded", "cursor-pointer"],
            txt: "Create",
          },
          {
            t: "button",
            attr: { type: "button" },
            cn: ["px-3", "py-1", "bg-gray-400", "text-white", "rounded", "cursor-pointer"],
            txt: "Cancel",
            events: {
              click: () => opnPagedialog(false),
            },
          },
        ],
      },
    ],
  });

  appendElement(body, dialog);
  fetchElement(".pathinput").focus();
}

const pagebtns = gardener({
  t: "div",
  cn: [
    "fixed",
    "bottom-20",
    "right-4",
    "flex",
    "flex-col",
    "gap-2",
    "bg-white",
    "shadow-lg",
    "rounded-xl",
    "p-3",
    "z-50",
  ],
  children: [
    {
      t: "button",
      cn: [
        "px-4",
        "py-2",
        "bg-blue-500",
        "text-white",
        "rounded-lg",
        "hover:bg-blue-600",
        "transition",
      ],
      children: [{ t: "span", txt: "New Page" }],
      events: {
        click: () => opnPagedialog(true),
      },
    },
    {
      t: "button",
      cn: [
        "px-4",
        "py-2",
        "bg-gray-800",
        "text-white",
        "rounded-lg",
        "hover:bg-gray-900",
        "transition",
      ],
      children: [{ t: "span", txt: "Save Template" }],
      events: {
        click: async () => {
          const routePathEl = fetchElement("#routePath") || fetchElement("#fileName");
          const result = await fetch("/savetemplate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: routePathEl ? routePathEl.innerText : "/" }),
          });

          const data = await result.json();
          alert(data.message);
        },
      },
    },
  ],
});

export const addPagebtn = gardener({
  t: "div",
  cn: ["fixed", "bottom-4", "right-4", "z-50"],
  events: {
    mouseenter: () => appendElement(addPagebtn, pagebtns),
    mouseleave: () => pagebtns.remove(),
  },
  children: [
    {
      t: "span",
      cn: [
        "flex",
        "items-center",
        "justify-center",
        "h-14",
        "w-14",
        "bg-black",
        "text-white",
        "fixed",
        "bottom-22",
        "right-2",
        "rounded-full",
        "shadow-lg",
        "cursor-pointer",
      ],
      txt: "GR",
    },
  ],
});
