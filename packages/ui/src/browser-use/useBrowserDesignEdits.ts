import { useCallback, useMemo, type MutableRefObject } from "react";
import {
  buildCssVariableTweakControls,
  DESIGN_PAGE_LIMITS,
  formatTweakValue,
  type DesignPageInfo,
  type DesignRuntimeCommand,
  type DesignSelectedElement,
} from "@tcode/design-runtime";
import {
  DESIGN_STYLE_CSS_NAMES,
  type DesignStyleProperty,
} from "@/browser-use/browserDesignProperties.js";
import type {
  DesignElementEdit,
  DesignWriteResult,
} from "@/browser-use/useBrowserDesignSourceWriter.js";

const selectorOf = (selection: DesignSelectedElement) => selection.element.selector ?? "";

/** 封装设计模式选中元素样式/文案及 CSS 变量的即时预览与源文件提交动作。 */
export function useBrowserDesignEdits({
  latestSelectionsRef,
  pageInfo,
  run,
  runLatest,
  commitElements,
  commitVariable,
  setVariablePreview,
}: {
  latestSelectionsRef: MutableRefObject<readonly DesignSelectedElement[]>;
  pageInfo: DesignPageInfo | null;
  run: (command: DesignRuntimeCommand) => Promise<unknown>;
  runLatest: (command: DesignRuntimeCommand) => Promise<unknown>;
  commitElements: (edits: readonly DesignElementEdit[]) => Promise<DesignWriteResult>;
  commitVariable: (name: string, value: string) => Promise<DesignWriteResult>;
  setVariablePreview: (name: string, value: string | null) => void;
}) {
  const previewStyle = useCallback(
    (property: DesignStyleProperty, value: string) => {
      for (const selection of latestSelectionsRef.current) {
        void run({
          type: "set-element-properties",
          selector: selectorOf(selection),
          styles: { [DESIGN_STYLE_CSS_NAMES[property]]: value },
        });
      }
    },
    [latestSelectionsRef, run],
  );

  const commitText = useCallback(
    async (text: string) => {
      const primary = latestSelectionsRef.current.at(-1);
      if (!primary || latestSelectionsRef.current.length !== 1) return;
      if ((primary.editable.text ?? "").length >= DESIGN_PAGE_LIMITS.longText) return;
      if (text === primary.editable.text) return;
      void runLatest({ type: "set-element-text", selector: selectorOf(primary), text });
      await commitElements([{ selection: primary, text }]);
    },
    [commitElements, latestSelectionsRef, runLatest],
  );

  const commitStyle = useCallback(
    async (property: DesignStyleProperty, value: string) => {
      const items = latestSelectionsRef.current;
      if (items.length === 0) return;
      previewStyle(property, value);
      await commitElements(
        items.map((selection) => ({
          selection,
          styles: { [DESIGN_STYLE_CSS_NAMES[property]]: value },
        })),
      );
    },
    [commitElements, latestSelectionsRef, previewStyle],
  );

  const tweakControls = useMemo(
    () => buildCssVariableTweakControls(pageInfo?.cssVariables ?? []),
    [pageInfo],
  );

  const previewVariable = useCallback(
    (name: string, value: string | number) => {
      const control = tweakControls.find((item) => item.id === name);
      if (control) setVariablePreview(name, formatTweakValue(control, value));
    },
    [setVariablePreview, tweakControls],
  );

  const commitVariableValue = useCallback(
    async (name: string, value: string | number) => {
      const control = tweakControls.find((item) => item.id === name);
      if (!control) return;
      const formatted = formatTweakValue(control, value);
      setVariablePreview(name, formatted);
      await commitVariable(name, formatted);
    },
    [commitVariable, setVariablePreview, tweakControls],
  );

  return {
    previewStyle,
    commitText,
    commitStyle,
    tweakControls,
    previewVariable,
    commitVariable: commitVariableValue,
  };
}
