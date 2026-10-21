# 项目任务未读

未读持久事实由所属 Host 的 TaskIndexRepo 拥有，界面只保存完成信号和在途命令。原后台终态信号沿现有处理入口写入；根项目 Provider 补充前台完成的窗口生命周期，不另写后台未读。

前台任务收到真实 terminal 信号时先记下该次 updatedAt，不立即制造蓝点。窗口失焦或页面隐藏时，按任务串行补写；聚焦或导航回该任务时，先等待补写落定，再用补写返回的 unreadAt 精确清除。快速失焦/聚焦、代理替换及重读不能丢失在途顺序，失败保留待重试记录。新运行信号使旧完成记录失效。补写在原数据库事务内比较 expectedUpdatedAt 和终态，版本变化、归档或已有提醒时不另造新 marker；本机和远端均使用同一合同。本轮不添加不存在的远端设备查看状态协议。

自动标题和终态快照可能在真实完成通知之后推进任务的 updatedAt。根层对已经收到的完成记录继续消费同一有序 Host 事件流：终态元数据只更新这条记录的已知版本，不新建完成提醒；任何较新运行状态立即撤销旧记录。补写在途时冻结本次比较版本，返回后按本次版本识别已分配的 marker；若有序元数据已证明同一完成推进到新版本，则沿原任务命令顺序重试一次当前版本。仅凭比较失败回包不能推断新一轮已完成，也不能把普通标题或快照当作新的完成通知。

```mermaid
sequenceDiagram
  participant UI as 根项目 Provider
  participant Queue as 单任务在途顺序
  participant Host as 所属 Host 任务服务
  participant DB as TaskIndexRepo
  Host-->>UI: 带版本的真实完成信号
  UI->>UI: 当前正在查看则保留该次完成
  UI->>Queue: 失焦时补写
  Queue->>Host: mark-unread(expectedUpdatedAt)
  Host->>DB: 同事务核对版本与终态
  DB-->>Queue: 精确 unreadAt
  UI->>Queue: 聚焦且仍在查看
  Queue->>Host: mark-read(expectedUnreadAt)
  Host->>DB: 原有 compare-and-clear
```

验收包含前台完成不立即写、隐藏时完成、快速失焦后聚焦、补写在途切任务、旧清除与新完成竞争、补写失败重试、完成后自动标题更新、标题与补写回包竞争、普通元数据不能新造完成、开始新运行后拒绝旧补写，以及同路径不同 Host。测试文件和数据库均放入 .codex-runtime/zcode-3.16.2。

Windows 任务栏角标的无障碍说明跟随应用语言；切换语言时使用同一份未读投影重新呈现，不改写任务未读事实。中文、英文和清除角标分别验证。
