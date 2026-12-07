import { handleRequest } from "./lib.js";

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};
