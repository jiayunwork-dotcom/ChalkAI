import type { ChalkAITextContainer } from "./types";

export const originalContainerCache: {
  [id: ChalkAITextContainer["id"]]:
    | {
        height: ChalkAITextContainer["height"];
      }
    | undefined;
} = {};

export const updateOriginalContainerCache = (
  id: ChalkAITextContainer["id"],
  height: ChalkAITextContainer["height"],
) => {
  const data =
    originalContainerCache[id] || (originalContainerCache[id] = { height });
  data.height = height;
  return data;
};

export const resetOriginalContainerCache = (
  id: ChalkAITextContainer["id"],
) => {
  if (originalContainerCache[id]) {
    delete originalContainerCache[id];
  }
};

export const getOriginalContainerHeightFromCache = (
  id: ChalkAITextContainer["id"],
) => {
  return originalContainerCache[id]?.height ?? null;
};
