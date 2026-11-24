// 舞台式页面背景识别与透明化控制器：经 `.toString()` 序列化后在 guest 页面执行，函数体必须自包含。

export interface DesignStageController {
  isPageBackdrop(element: Element): boolean;
  updateStage(): boolean;
  isStage(): boolean;
  handleStageResize(): void;
  dispose(): void;
}

export function createDesignStageController(
  runtimeAttr: string,
  onStageChanged: (stageBackdrop: boolean) => void,
): DesignStageController {
  const isOwnElement = (element: Element) => element.hasAttribute(runtimeAttr);
  const sourceChildren = (parent: Element) =>
    Array.from(parent.children).filter((child) => !isOwnElement(child));

  const LAYOUT_TAGS = new Set([
    "DIV",
    "MAIN",
    "SECTION",
    "ARTICLE",
    "ASIDE",
    "HEADER",
    "FOOTER",
    "NAV",
    "FORM",
  ]);
  const isLayoutContainer = (element: Element) =>
    LAYOUT_TAGS.has(element.tagName) &&
    !Array.from(element.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()),
    );

  const backdropChain = (): Element[] => {
    const body = document.body;
    if (!body) return [document.documentElement];
    const chain: Element[] = [document.documentElement, body];
    const bodyRect = body.getBoundingClientRect();
    let node: Element = body;
    while (true) {
      const children = sourceChildren(node);
      if (children.length !== 1) return chain;
      const child = children[0]!;
      // 只穿过布局容器：带内容或直接含文字的元素属于用户可选对象，不是背景。
      if (!isLayoutContainer(child)) return chain;
      const rect = child.getBoundingClientRect();
      if (
        Math.abs(rect.width - bodyRect.width) > 2 ||
        Math.abs(rect.height - bodyRect.height) > 2
      ) {
        return chain;
      }
      chain.push(child);
      node = child;
    }
  };

  const hasOwnBackground = (element: Element) => {
    const style = getComputedStyle(element);
    return (
      style.backgroundImage !== "none" ||
      !/^rgba\(.*,\s*0\)$|^transparent$/u.test(style.backgroundColor)
    );
  };
  const isLightColor = (color: string) => {
    const [r = 0, g = 0, b = 0, a = 1] = (color.match(/[\d.]+/gu) ?? []).map(Number);
    return a === 0 || (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
  };
  const STAGE_SCAN_LIMIT = 3000;
  const findBoards = (): Element[] => {
    const boards: Element[] = [];
    const elements = document.body ? document.body.querySelectorAll("*") : [];
    for (let index = 0; index < elements.length && index < STAGE_SCAN_LIMIT; index += 1) {
      const element = elements[index]!;
      if (isOwnElement(element) || boards.some((board) => board.contains(element))) continue;
      const rect = element.getBoundingClientRect();
      if (
        rect.width >= 160 &&
        rect.height >= 160 &&
        rect.width <= window.innerWidth * 0.7 &&
        hasOwnBackground(element)
      ) {
        boards.push(element);
      }
    }
    return boards;
  };

  const textOnBackdropIsLight = (boards: Element[], chain: Element[]) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let count = 0; count < STAGE_SCAN_LIMIT; count += 1) {
      const node = walker.nextNode();
      if (!node) return true;
      const parent = node.parentElement;
      if (!parent || !node.textContent?.trim() || parent.getClientRects().length === 0) continue;
      if (boards.some((board) => board.contains(parent))) continue;
      let painted: Element | null = parent;
      while (painted && !chain.includes(painted) && !hasOwnBackground(painted)) {
        painted = painted.parentElement;
      }
      const onBackdrop = !painted || chain.includes(painted);
      if (onBackdrop && !isLightColor(getComputedStyle(parent).color)) return false;
    }
    return true;
  };

  let stageBoards: Element[] = [];
  const isPageBackdrop = (element: Element) =>
    backdropChain().includes(element) ||
    (stageBoards.length > 0 &&
      !stageBoards.some((board) => board.contains(element)) &&
      stageBoards.some((board) => element.contains(board)) &&
      !hasOwnBackground(element));

  const stageStyle = document.createElement("style");
  stageStyle.setAttribute(runtimeAttr, "");
  const stageBackdrop = (): Element[] | null => {
    stageStyle.remove();
    const chain = backdropChain();
    const boards = findBoards().filter((board) => !chain.includes(board));
    const root = document.documentElement;
    const fitsViewport =
      root.scrollHeight <= window.innerHeight + 1 && root.scrollWidth <= window.innerWidth + 1;
    stageBoards =
      fitsViewport && boards.length > 0 && textOnBackdropIsLight(boards, chain) ? boards : [];
    return stageBoards.length > 0 ? chain : null;
  };

  const backdropSelector = (element: Element): string => {
    if (element === document.documentElement) return "html";
    if (element === document.body) return "body";
    const parent = element.parentElement!;
    return `${backdropSelector(parent)} > :nth-child(${Array.from(parent.children).indexOf(element) + 1})`;
  };
  let isStage = false;
  const updateStage = () => {
    const chain = stageBackdrop();
    const changed = isStage !== (chain !== null);
    isStage = chain !== null;
    stageStyle.textContent = chain
      ? `${chain.map(backdropSelector).join(",")}{background:transparent!important;box-shadow:none!important}`
      : "";
    if (isStage && !stageStyle.isConnected) {
      (document.head ?? document.documentElement).append(stageStyle);
    }
    if (!isStage) stageStyle.remove();
    return changed;
  };
  const handleStageResize = () => {
    if (updateStage()) onStageChanged(isStage);
  };

  return {
    isPageBackdrop,
    updateStage,
    isStage: () => isStage,
    handleStageResize,
    dispose: () => {
      stageStyle.remove();
    },
  };
}
