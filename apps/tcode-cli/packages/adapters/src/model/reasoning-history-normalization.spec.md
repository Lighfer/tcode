# 空assistant过滤后的用户消息

跨模型不兼容的reasoning先按既有规则清理。删除纯reasoning或空白assistant时，仅合并删除点两侧的user，并插入原消息拼接所需换行；其他已相邻user不重复合并。保留工具调用、附件顺序和cacheControl，以调用端原消息为输入，不原地改写。

验收覆盖纯reasoning、空白占位、已有相邻user、附件、tool call和目标模型变更。
