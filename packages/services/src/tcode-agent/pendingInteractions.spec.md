# Host待处理交互镜像

`pendingPermissions`与`pendingUserInputs`只用于反向请求去重和本地诊断，不是CLI权限等待者的事实所有者。业务键沿workspace identity、sessionId与requestId生成，同一业务请求重发只替换协议请求ID，不重复发给UI。

同一client收到合法`permission.resolved`或`userInput.resolved`事实时，以其requestId移除对应镜像；取消同样以CLI发布的终态处理。旧client、不同identity或不同session的终态不能删除当前请求，仍执行既有事件去重/顺序投影。旧协议没有requestId的终态不猜测关联，沿原client失效/整体dispose清理。不能因关闭tab删除CLI权限或伪造授权。

v4会话不向Host投影legacy`session/event`终态，上一段的事件清理对它们不会触发，镜像只能由Host自己发出的应答命令收口：`resolveInteraction`命令经同一client被CLI受理（`accepted`、`duplicate`或`noop`；`noop`表示已被先到者收口）后，以命令的sessionId与interactionId（等同业务requestId）移除permission与userInput两类镜像，旧client同样不能删除当前请求。`rejected`、`stale`、`failed`或请求异常说明请求仍未收口，保留镜像。用户中断、超时或CLI自行收口时Host看不到应答命令，这类镜像沿client失效/整体dispose清理，诊断计数在这些场景下偏高，不代表仍有活跃等待者。

验收以真实Host service和独立stdio测试进程发反向请求/终态：重发不增加计数，两identity同session/request保持隔离，正常或取消终态后计数回落，另一个identity保持。`pendingInteractionMirror.test.ts`固定“哪些命令与应答结果算收口、旧client不能删新请求”的判定；真实桌面端处理权限卡片后，Host每60秒写出的内存诊断日志里`agent.pendingPermissions`随之回落。实际CLI取消及投影链另由runtime验收，诊断计数不当作活跃等待者数量。
