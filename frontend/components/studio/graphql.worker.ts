import { compareGraphql } from "./graphql";
self.onmessage = ({ data: [a, b] }) => {
  try {
    self.postMessage({ result: compareGraphql(a, b) });
  } catch (e) {
    self.postMessage({
      error:
        e instanceof Error
          ? e.message.slice(0, 280)
          : "Invalid GraphQL schema.",
    });
  }
};
