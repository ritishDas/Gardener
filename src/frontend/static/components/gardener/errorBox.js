import { gardener, fetchElement, appendElement } from '../../gardener.js'
import { mode } from '../../gardenerConfig.js'

const body = fetchElement('body');

export function gardenerError(error) {
  if (mode !== 'dev') {
    console.error(error);
    return;
  }

  const targetBody = body || fetchElement('body') || document.body;
  appendElement(targetBody, gardener`
    <div class="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-11/12 max-w-md bg-white text-gray-800 shadow-2xl border-l-8 border-red-600 rounded-r-lg z-[100] p-0 overflow-hidden">
      <div class="bg-red-50 p-4 flex items-center gap-3">
        <h2 class="text-red-700 font-bold text-lg uppercase tracking-wider">⚠️ System Error</h2>
      </div>
      <div class="p-6 bg-white">
        <p class="font-mono text-sm bg-gray-100 p-3 rounded border border-gray-200 break-words">${error}</p>
        <button type="button" class="mt-4 w-full py-2 bg-gray-800 text-white rounded hover:bg-black transition-colors cursor-pointer" onclick=${(e) => e.target.closest('.fixed').remove()}>
          Dismiss
        </button>
      </div>
    </div>
  `);
}
