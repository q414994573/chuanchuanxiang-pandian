# 定稿手机通知

排查某条通知晚到时，先取得订单及修订编号，再分别核对两个收件账号。设计沿革、事故复现、可直接使用的只读查询和真机时间线见[手机定稿通知维护交接](../docs/手机定稿通知交接.md)。每轮验收结果见[工作日志](../docs/工作日志.md)。

正式启用需要一个免费 Workers 服务、一个免费 D1 数据库和一个仅有 Firestore 读取权限的服务账号。无需更改订单写入逻辑或 Firestore 规则。网页在配置完成前隐藏订阅入口。

1. 在自己的 Cloudflare 免费账号创建 D1 数据库，将其 ID 写入 wrangler.jsonc。应用 schema.sql。用餐厅控制的账号部署，保留私钥在 Workers Secrets。
2. 生成 P-256 VAPID 密钥，将未压缩公钥和 32 字节私钥的 base64url 表示分别存为 VAPID_PUBLIC 和 VAPID_PRIVATE。VAPID_SUBJECT 填站点负责人的 mailto 联系地址。FIRESTORE_READER 填专用 Google 服务账号的 JSON，仅授予该项目的 roles/datastore.viewer。代码读取订单修订的日期、状态、版本、操作人、修改时间、编号、订货数量与单位，以及设备所属成员的有效状态。
3. 在 notifications 目录运行 npm ci、npm test、npx wrangler d1 execute ccx-order-notices --remote --file=schema.sql，再执行 npx wrangler deploy。将正式 Worker 的 HTTPS 根地址（不带尾部斜线）写入 ordering/firebase-config.json 的 phonePushUrl。每部手机需单独开启并允许通知。
4. 实机验收用隔离项目、独立 D1 与订阅、独立域名。将 Worker 的项目和来源改成测试值，使用测试项目的只读身份。测试手机关掉页面后，从另一账号首次定稿、解除后重新定稿；核对锁屏的日期星期和点击打开。正式店内测试订单编号 test- 被正式发送器排除。

服务每分钟检查近期有改动的正式订单和已确认的历史修订。两分钟重叠扫描和每设备/修订唯一记录用于重试。已定稿单保存数量或单位变动时，一次保存为一个改单事件，横幅最多三项，点击可读该次保存的全部改动。草稿编辑、解除定稿、无变化保存均静默。两台手机使用同一操作账号时，两台都跳过。每次实际发送前重新检查接收方成员权限。系统推送可能受网络与专注模式影响；供应商复制独立运行。

已建立通知 D1 并初始化 schema 后，项目所有者可以在自己的 Google Cloud Shell 仓库副本中运行 `bash notifications/setup-cloud-shell.sh`，通过终端给出的 Cloudflare 设备授权页批准发布。脚本使用临时目录传送私钥到 Worker Secrets，已有完整推送密钥时沿用原密钥。服务端部署成功后还须核对 Worker 并配置正式入口和验证真机订阅。

定稿或已定稿单保存修改成功后，网页异步 POST /finalized，携带登录令牌及订单编号、mutationId。服务核实已保存且属于当前成员的修订，并比较相邻已定稿版本识别改单。两条路径共享 D1 投递记录，每分钟任务继续覆盖旧客户端、请求中断和漏发。

order7 对不同收件设备并行投递。单设备内本批次仍按原顺序处理，每条投递的去重、领取、超时和重试独立。用 npm run test:edge 验证一家推送服务挂起时另一家已开始接收。

订货群的每条定稿或改单提醒从该次提交的服务端 `updatedAt` 起有效 8 小时。即时触发、扫描、网络恢复、重试和下一次改单都不会延长这一期限。旧队列按原提交时间重新限制，缺少时间的旧任务停止重试。推送内容带有 `revision`、`finalizedAt`、`expires` 和 `serverNow`，其中提交时间为 ISO 字符串，后两个时间为毫秒数。发给推送服务的 TTL 只取剩余的整秒。已展示的系统卡片由客户端在可执行时清理，设备休眠可能延迟移除。订单修订和订货群的查询历史仍保留，测试通知、设备回执和订单备份各沿用原期限。

/order-history 只允许已由 Firebase 验证的活跃门店成员 POST 读取，响应禁止缓存。D1 的 legacy_order_history 独立存放旧归档，不是投递表，也不是 Firebase 的营业订单。主键 day，每个商品的 amounts 数组依次是库存和订量，保留 null、0 及文字的区别。原私有备份用于恢复。向新环境迁移时先验证原始归档的日期、商品 ID、名称与单位，再在受控环境导入，最后逐项回读。不要把归档数值、迁移 SQL 或成员令牌提交到仓库。
