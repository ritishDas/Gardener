import { gardener } from "../../gardener.js";

let result;
export function parserWindow(text) {
  const handleCopy = (e) => {
    navigator.clipboard.writeText(text);
    e.currentTarget.textContent = "copied";
  };

  result = gardener`
    <div class="fixed border-2 border-black bg-gray-500 text-white rounded-lg z-90 w-2/4 h-2/4 left-1/4 flex flex-col justify-between top-1/4">
      <div class="bg-gray-200 h-15 text-black rounded-t-lg flex items-center justify-around">
        <h3 class="font-bold p-5">Parser Window</h3>
        <div class="flex gap-3">
          <button id="copybtn" type="button" class="p-2 bg-green-300 rounded-lg cursor-pointer" onclick=${handleCopy}>
            Copy Component
          </button>
          <button type="button" class="p-2 bg-gray-300 rounded-lg cursor-pointer" onclick=${() => result.remove()}>
            Close
          </button>
        </div>
      </div>
      <pre class="p-5 overflow-auto font-mono text-sm whitespace-pre-wrap flex-1">${text}</pre>
    </div>
  `;

  return result;
}
