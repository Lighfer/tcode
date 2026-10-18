import { config } from "zod";

// 管理页的内容安全策略不允许 eval。zod 默认会用 new Function 探测能否即时编译，
// 探测虽被拦截并捕获，浏览器仍会为它产生一条策略违规报告；声明 jitless 后直接跳过探测。
// zod 在创建对象模式时读取该配置，因此本模块必须是入口的第一个导入，先于任何模式的创建。
config({ jitless: true });
