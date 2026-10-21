# 插件详情读取与写锁

插件存储锁仍唯一协调安装、刷新、卸载和 manifest 懒写。详情已有 manifest 时只读，不等待长时间下载的全局写锁；缺 manifest 时，protocol 将原写锁注入 bootstrap，再交给 marketplace 的缺失分支。取得锁后沿原 ensure 函数复查，避免并发初始化覆盖。默认内置市场、Hub 和个人来源规则不变，不引入公网兜底。验收覆盖安装持锁时缓存详情可读、缺失 manifest 串行、异常释放锁及内置来源初始化。
