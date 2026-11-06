# Hub 公开客户端配置

公开快照只包含已声明的字段。保留 pluginStoreOrder 的既有解析语义，新增可选 uiPluginRecommendations，元素只有 pluginId 与 surfaceId。解析后去除两字段首尾空白并剔除额外键；数组缺失、非数组或任一元素无效时返回空推荐列表，旧调用方无需补此字段。

推荐来源沿现有 Hub clientConfigService.getSnapshot，不新增官方目录、账号或遥测请求。推荐本身不安装、启用或授予插件权限。消费方仍以实际已安装/启用与 surface 元数据判断可用入口。
