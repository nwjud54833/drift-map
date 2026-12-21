import { analyze } from "./analysis";
self.onmessage = (event: MessageEvent<Parameters<typeof analyze>>) => {
  try {
    self.postMessage({ result: analyze(...event.data) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : "Comparison failed.",
    });
  }
};
