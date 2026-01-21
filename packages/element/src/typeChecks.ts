import { ROUNDNESS, assertNever } from "@excalidraw/common";

import { pointsEqual } from "@excalidraw/math";

import type { ElementOrToolType } from "@excalidraw/excalidraw/types";

import type { MarkNonNullable } from "@excalidraw/common/utility-types";

import type {
  ChalkAIElement,
  ChalkAITextElement,
  ChalkAIEmbeddableElement,
  ChalkAILinearElement,
  ChalkAIBindableElement,
  ChalkAIFreeDrawElement,
  InitializedChalkAIImageElement,
  ChalkAIImageElement,
  ChalkAITextElementWithContainer,
  ChalkAITextContainer,
  ChalkAIFrameElement,
  RoundnessType,
  ChalkAIFrameLikeElement,
  ChalkAIElementType,
  ChalkAIIframeElement,
  ChalkAIIframeLikeElement,
  ChalkAIMagicFrameElement,
  ChalkAIArrowElement,
  ChalkAIElbowArrowElement,
  ChalkAILineElement,
  ChalkAIFlowchartNodeElement,
  ChalkAILinearElementSubType,
} from "./types";

export const isInitializedImageElement = (
  element: ChalkAIElement | null,
): element is InitializedChalkAIImageElement => {
  return !!element && element.type === "image" && !!element.fileId;
};

export const isImageElement = (
  element: ChalkAIElement | null,
): element is ChalkAIImageElement => {
  return !!element && element.type === "image";
};

export const isEmbeddableElement = (
  element: ChalkAIElement | null | undefined,
): element is ChalkAIEmbeddableElement => {
  return !!element && element.type === "embeddable";
};

export const isIframeElement = (
  element: ChalkAIElement | null,
): element is ChalkAIIframeElement => {
  return !!element && element.type === "iframe";
};

export const isIframeLikeElement = (
  element: ChalkAIElement | null,
): element is ChalkAIIframeLikeElement => {
  return (
    !!element && (element.type === "iframe" || element.type === "embeddable")
  );
};

export const isTextElement = (
  element: ChalkAIElement | null,
): element is ChalkAITextElement => {
  return element != null && element.type === "text";
};

export const isFrameElement = (
  element: ChalkAIElement | null,
): element is ChalkAIFrameElement => {
  return element != null && element.type === "frame";
};

export const isMagicFrameElement = (
  element: ChalkAIElement | null,
): element is ChalkAIMagicFrameElement => {
  return element != null && element.type === "magicframe";
};

export const isFrameLikeElement = (
  element: ChalkAIElement | null,
): element is ChalkAIFrameLikeElement => {
  return (
    element != null &&
    (element.type === "frame" || element.type === "magicframe")
  );
};

export const isFreeDrawElement = (
  element?: ChalkAIElement | null,
): element is ChalkAIFreeDrawElement => {
  return element != null && isFreeDrawElementType(element.type);
};

export const isFreeDrawElementType = (
  elementType: ChalkAIElementType,
): boolean => {
  return elementType === "freedraw";
};

export const isLinearElement = (
  element?: ChalkAIElement | null,
): element is ChalkAILinearElement => {
  return element != null && isLinearElementType(element.type);
};

export const isLineElement = (
  element?: ChalkAIElement | null,
): element is ChalkAILineElement => {
  return element != null && element.type === "line";
};

export const isArrowElement = (
  element?: ChalkAIElement | null,
): element is ChalkAIArrowElement => {
  return element != null && element.type === "arrow";
};

export const isElbowArrow = (
  element?: ChalkAIElement,
): element is ChalkAIElbowArrowElement => {
  return isArrowElement(element) && element.elbowed;
};

/**
 * sharp or curved arrow, but not elbow
 */
export const isSimpleArrow = (
  element?: ChalkAIElement,
): element is ChalkAIArrowElement => {
  return isArrowElement(element) && !element.elbowed;
};

export const isSharpArrow = (
  element?: ChalkAIElement,
): element is ChalkAIArrowElement => {
  return isArrowElement(element) && !element.elbowed && !element.roundness;
};

export const isCurvedArrow = (
  element?: ChalkAIElement,
): element is ChalkAIArrowElement => {
  return (
    isArrowElement(element) && !element.elbowed && element.roundness !== null
  );
};

export const isLinearElementType = (
  elementType: ElementOrToolType,
): boolean => {
  return (
    elementType === "arrow" || elementType === "line" // || elementType === "freedraw"
  );
};

export const isBindingElement = (
  element?: ChalkAIElement | null,
  includeLocked = true,
): element is ChalkAIArrowElement => {
  return (
    element != null &&
    (!element.locked || includeLocked === true) &&
    isBindingElementType(element.type)
  );
};

export const isBindingElementType = (
  elementType: ElementOrToolType,
): boolean => {
  return elementType === "arrow";
};

export const isBindableElement = (
  element: ChalkAIElement | null | undefined,
  includeLocked = true,
): element is ChalkAIBindableElement => {
  return (
    element != null &&
    (!element.locked || includeLocked === true) &&
    (element.type === "rectangle" ||
      element.type === "diamond" ||
      element.type === "ellipse" ||
      element.type === "image" ||
      element.type === "iframe" ||
      element.type === "embeddable" ||
      element.type === "frame" ||
      element.type === "magicframe" ||
      (element.type === "text" && !element.containerId))
  );
};

export const isRectanguloidElement = (
  element?: ChalkAIElement | null,
): element is ChalkAIBindableElement => {
  return (
    element != null &&
    (element.type === "rectangle" ||
      element.type === "diamond" ||
      element.type === "image" ||
      element.type === "iframe" ||
      element.type === "embeddable" ||
      element.type === "frame" ||
      element.type === "magicframe" ||
      (element.type === "text" && !element.containerId))
  );
};

// TODO: Remove this when proper distance calculation is introduced
// @see binding.ts:distanceToBindableElement()
export const isRectangularElement = (
  element?: ChalkAIElement | null,
): element is ChalkAIBindableElement => {
  return (
    element != null &&
    (element.type === "rectangle" ||
      element.type === "image" ||
      element.type === "text" ||
      element.type === "iframe" ||
      element.type === "embeddable" ||
      element.type === "frame" ||
      element.type === "magicframe" ||
      element.type === "freedraw")
  );
};

export const isTextBindableContainer = (
  element: ChalkAIElement | null,
  includeLocked = true,
): element is ChalkAITextContainer => {
  return (
    element != null &&
    (!element.locked || includeLocked === true) &&
    (element.type === "rectangle" ||
      element.type === "diamond" ||
      element.type === "ellipse" ||
      isArrowElement(element))
  );
};

export const isChalkAIElement = (
  element: any,
): element is ChalkAIElement => {
  const type: ChalkAIElementType | undefined = element?.type;
  if (!type) {
    return false;
  }
  switch (type) {
    case "text":
    case "diamond":
    case "rectangle":
    case "iframe":
    case "embeddable":
    case "ellipse":
    case "arrow":
    case "freedraw":
    case "line":
    case "frame":
    case "magicframe":
    case "image":
    case "selection": {
      return true;
    }
    default: {
      assertNever(type, null);
      return false;
    }
  }
};

export const isFlowchartNodeElement = (
  element: ChalkAIElement,
): element is ChalkAIFlowchartNodeElement => {
  return (
    element.type === "rectangle" ||
    element.type === "ellipse" ||
    element.type === "diamond"
  );
};

export const hasBoundTextElement = (
  element: ChalkAIElement | null,
): element is MarkNonNullable<ChalkAIBindableElement, "boundElements"> => {
  return (
    isTextBindableContainer(element) &&
    !!element.boundElements?.some(({ type }) => type === "text")
  );
};

export const isBoundToContainer = (
  element: ChalkAIElement | null,
): element is ChalkAITextElementWithContainer => {
  return (
    element !== null &&
    "containerId" in element &&
    element.containerId !== null &&
    isTextElement(element)
  );
};

export const isArrowBoundToElement = (element: ChalkAIArrowElement) => {
  return !!element.startBinding || !!element.endBinding;
};

export const isUsingAdaptiveRadius = (type: string) =>
  type === "rectangle" ||
  type === "embeddable" ||
  type === "iframe" ||
  type === "image";

export const isUsingProportionalRadius = (type: string) =>
  type === "line" || type === "arrow" || type === "diamond";

export const canApplyRoundnessTypeToElement = (
  roundnessType: RoundnessType,
  element: ChalkAIElement,
) => {
  if (
    (roundnessType === ROUNDNESS.ADAPTIVE_RADIUS ||
      // if legacy roundness, it can be applied to elements that currently
      // use adaptive radius
      roundnessType === ROUNDNESS.LEGACY) &&
    isUsingAdaptiveRadius(element.type)
  ) {
    return true;
  }
  if (
    roundnessType === ROUNDNESS.PROPORTIONAL_RADIUS &&
    isUsingProportionalRadius(element.type)
  ) {
    return true;
  }

  return false;
};

export const getDefaultRoundnessTypeForElement = (
  element: ChalkAIElement,
) => {
  if (isUsingProportionalRadius(element.type)) {
    return {
      type: ROUNDNESS.PROPORTIONAL_RADIUS,
    };
  }

  if (isUsingAdaptiveRadius(element.type)) {
    return {
      type: ROUNDNESS.ADAPTIVE_RADIUS,
    };
  }

  return null;
};

export const getLinearElementSubType = (
  element: ChalkAILinearElement,
): ChalkAILinearElementSubType => {
  if (isSharpArrow(element)) {
    return "sharpArrow";
  }
  if (isCurvedArrow(element)) {
    return "curvedArrow";
  }
  if (isElbowArrow(element)) {
    return "elbowArrow";
  }
  return "line";
};

/**
 * Checks if current element points meet all the conditions for polygon=true
 * (this isn't a element type check, for that use isLineElement).
 *
 * If you want to check if points *can* be turned into a polygon, use
 *  canBecomePolygon(points).
 */
export const isValidPolygon = (
  points: ChalkAILineElement["points"],
): boolean => {
  return points.length > 3 && pointsEqual(points[0], points[points.length - 1]);
};

export const canBecomePolygon = (
  points: ChalkAILineElement["points"],
): boolean => {
  return (
    points.length > 3 ||
    // 3-point polygons can't have all points in a single line
    (points.length === 3 && !pointsEqual(points[0], points[points.length - 1]))
  );
};
