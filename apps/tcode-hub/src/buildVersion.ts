declare const __TCODE_HUB_VERSION__: string;

/** 打包时从 Hub 自身 package.json 注入；源码运行不会冒充正式构建。 */
export const hubBuildVersion =
  typeof __TCODE_HUB_VERSION__ === "string" ? __TCODE_HUB_VERSION__ : "development";
