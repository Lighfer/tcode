# Windows 进程树回收

MCP stdio 服务器与 Bash 工具在 Windows 上启动的后代进程，由 Job Object 兜底回收，`taskkill /T` 只是回退。清理失败不能伪装成成功，多个会话同时关闭也不能让清理整体失败。

## 为什么不能只靠 taskkill /T

`taskkill /T` 沿进程表里的父进程链寻找后代。Git Bash（MSYS）启动的 `sleep.exe` 等进程，其 Windows 父进程可能是已退出或不在根进程树内的中间进程：实测根 `bash.exe` 下 `taskkill /pid <根> /T /F` 成功返回后，`sleep.exe` 仍然存活，父进程不在被结束的树里。Job Object 按进程归属回收，后代无论父进程是否还在都属于同一个 job，`TerminateJobObject` 能一并结束；同一条命令挂入 Job Object 后实测 `sleep.exe` 随之结束。

## Job Object 托管

- 子进程 spawn 后立即挂入 job（不是 CREATE_SUSPENDED 创建）。挂入之前已经创建的后代不在 job 内，只能由 taskkill 回退兜底。这个窗口不是可以忽略的：Git 的 `bin\bash.exe` 是启动器，约 9 ms 后就会拉起真正的 `usr\bin\bash.exe`，而首次动态导入 koffi 要十几毫秒；实测 spawn 之后才加载原生接口时，Bash 取消后 `sleep.exe` 仍然残留。因此必须在 spawn 之前预加载原生接口，spawn 返回后立刻发起挂入，使挂入只剩微任务级的延迟；预加载后同一场景连续 10 次取消均无残留。MCP stdio 的启动器通常更慢才派生后代，同样在 `start()` 里先预加载。
- MCP stdio 的 job 带 `KILL_ON_JOB_CLOSE`。SDK 的 `StdioClientTransport.close()` 不会触发它的私有 `_dispose`，所以关闭连接时由适配器显式先终止并关闭 job，再对仍持有 pid 的根进程执行 taskkill 回退；根进程退出后 SDK 会清掉 pid，因此 job 终止必须排在 pid 判断之前。
- Bash 的 job 不带 `KILL_ON_JOB_CLOSE`：命令正常结束或已后台化后遗留的后台进程保持原有语义，只有取消、超时、TaskStop 与 adapter 关闭才执行 `TerminateJobObject`，执行结束后只关闭句柄。终止顺序是先 `taskkill /T /F`，其结束（或无法启动、改为直接结束根进程）之后再终止并关闭 job；job 的所有权随终止调用转移，adapter 关闭时与 taskkill 一起等待完成。挂入在 spawn 后立即开始，终止前必须等到挂入结果。
- Bash 命令结束时，如果本次创建过输出文件，尚未终止的 job 不再直接关闭，而是连同输出文件的采样句柄一起移交给适配器持有的残留看守。看守发现输出文件超过上限且仍在增长时，才终止并关闭 job；其余情况在文件停止增长、适配器关闭或读取失败后只关闭句柄。已经由取消、超时、超限路径终止并关闭的 job 不再移交，看守此时只核实文件是否还在增长。根进程退出后不再按 pid 执行 `taskkill`，pid 可能已被其他进程复用，规则见 `exec/bash-output-limit.spec.md`。
- Job Object 依赖 koffi。桌面安装包的 Agent 目录必须随包带 koffi，见 `packages/desktop/desktop-release.spec.md`。koffi 加载失败时整个进程只记录一次 warn，包含 koffi 的原始错误、平台与架构，之后回退到 taskkill；挂入失败每个进程记一条 warn，包含 pid。

## taskkill 回退

- 进程级并发上限 4，超出的排队，排队时间不计入超时。逐条 taskkill 的耗时随并发数累加，19 个同时发起时全部超过原来的 2 秒上限，整套 MCP 进程因此残留。
- 单次执行上限 10 秒。失败（超时、非零退出、启动失败）且根进程仍存活时最多尝试 3 次，两次之间间隔 300 毫秒；根进程在任何一次之后已经退出视为成功。
- 最终失败的错误信息包含 pid、尝试次数、最后一次的状态（timeout、退出码或错误码）、总耗时与 taskkill 输出摘要；中间每次失败由调用方记一条 warn。
- 清理失败仍由调用方保留所有权并向上抛出，之后的重试沿 `pool-lifecycle.spec.md` 与 `tcode-protocol-v4/runtime-initialization.spec.md` 的重试规则。

验收：taskkill 回退的并发上限、重试、已退出判定与最终错误内容由注入的 execFile/kill/sleep 隔离测试覆盖；Job Object 的加载失败只记一次日志、挂入失败记日志、Bash 的 job 不带 KILL_ON_JOB_CLOSE 由注入的原生接口测试覆盖；Bash 取消的“先 taskkill、后终止 job、关闭时等待”顺序与失败可见由假 taskkill 和假 job 的隔离测试覆盖；真实 Git Bash 下取消后 MSYS 启动的 `sleep.exe` 一并结束，以及 MCP 连接回收后根进程退出遗留的后代被结束，由 win32 真实进程测试覆盖（未安装 Git Bash 或非 Windows 时跳过）；输出文件超限后的终止核实、根进程退出后写入进程的回收与没有 job 时的 error 日志，由 `exec/bash-output-limit.spec.md` 列出的测试覆盖。打包后的 Agent 能真实加载随包 koffi 需在安装包上单独核对。
