import { fetchElement } from "./gardener.js"

export const mode =
  fetchElement('#node_env')?.textContent?.trim() === 'development'
    ? 'dev'
    : 'prod';

