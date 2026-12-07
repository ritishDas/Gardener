import { gardener, fetchElement, appendElement } from "../../gardener.js";
import { gardenerError } from "./errorBox.js";

const body = fetchElement("body");

function opnPagedialog(btn = true) {
  const existing = document.querySelector(".addpageform");
  if (existing) existing.remove();
  if (!btn) return;

  const handleSubmit = async (e) => {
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
  };

  const dialog = gardener`
    <form class="addpageform fixed left-2/5 bg-gray-200 rounded-lg top-2/5 flex flex-col p-5 gap-2 z-50" onsubmit=${handleSubmit}>
      <label>ENTER PATH FOR NEW PAGE</label>
      <input name="page" placeholder="/about" class="pathinput bg-white p-2 rounded" />
      <div class="flex gap-2 mt-2">
        <button type="submit" class="px-3 py-1 bg-blue-500 text-white rounded cursor-pointer">Create</button>
        <button type="button" class="px-3 py-1 bg-gray-400 text-white rounded cursor-pointer" onclick=${() => opnPagedialog(false)}>Cancel</button>
      </div>
    </form>
  `;

  appendElement(body, dialog);
  fetchElement(".pathinput").focus();
}

const handleSaveTemplate = async () => {
  const routePathEl = fetchElement("#routePath") || fetchElement("#fileName");
  const result = await fetch("/savetemplate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: routePathEl ? routePathEl.innerText : "/" }),
  });

  const data = await result.json();
  alert(data.message);
};

const pagebtns = gardener`
  <div class="fixed bottom-20 right-4 flex flex-col gap-2 bg-white shadow-lg rounded-xl p-3 z-50">
    <button type="button" class="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition" onclick=${() => opnPagedialog(true)}>
      <span>New Page</span>
    </button>
    <button type="button" class="px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-900 transition" onclick=${handleSaveTemplate}>
      <span>Save Template</span>
    </button>
  </div>
`;

export const addPagebtn = gardener`
  <div class="fixed bottom-4 right-4 z-50" onmouseenter=${() => appendElement(addPagebtn, pagebtns)} onmouseleave=${() => pagebtns.remove()}>
    <span class="flex items-center justify-center h-14 w-14 bg-black text-white fixed bottom-22 right-2 rounded-full shadow-lg cursor-pointer">GR</span>
  </div>
`;
