import { timeline } from "./history";
self.onmessage = (event: MessageEvent<Parameters<typeof timeline>>) => {
  try {
    self.postMessage({ items: timeline(...event.data) });
  } catch {
    self.postMessage({
      error:
        "Unable to compare this snapshot history. Check the saved versions.",
    });
  }
};
