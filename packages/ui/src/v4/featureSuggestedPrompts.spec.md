# 主动任务推荐语料

## 行为

新建任务空态的「主动任务推荐」从 `featureSuggestedPrompts.ts` 按办公、编码两个模式各自取池，每批展示最多三条，轮换逻辑见 `featureSuggestedPromptRotation.ts`。

- 推荐语料只能引用当前客户端真实存在的功能。点击推荐会把长提示词填进输入框，指向不存在的功能会让用户得到无法完成的任务。
- 闲时任务功能已经移除，展示文案与提示词（中英文）都不得出现「闲时任务」。定时任务属于自动化功能，可以继续推荐。

## 所有者

`featureSuggestedPrompts` 是推荐语料的唯一来源；`getRecommendedPromptPool` 只按模式过滤，不改写内容。

## 验收

- 办公与编码模式的推荐池都不含已移除功能的文案
- 删减语料后每个模式的推荐池仍不少于三条，空态每批仍能凑满三条

测试：`packages/ui/test/featureSuggestedPromptsCatalog.test.ts`
