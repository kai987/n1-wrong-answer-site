# JLPT N1 真题练习与错题复习

## 手机在线答题

[GitHub Pages 真题练习](https://kai987.github.io/n1-wrong-answer-site/practice.html) 支持直接在线练习。首次使用时，请在个人设备的浏览器中打开专用二维码里的链接，或点「解锁真题」粘贴个人链接。链接包含访问密钥，请勿转发。普通公开网址可使用答题卡。

解锁后，浏览器会尝试将不可导出的 CryptoKey 存入 IndexedDB。退出云端错题本不会清除它。「已解锁 · 锁定」可移除此浏览器记住的访问权限。私密浏览、清理站点数据或更换浏览器后可能需要再次扫码。密钥位于链接片段，练习页读取后会从地址栏移除。请只在可信任的设备使用，同一域名下的其他应用可能共享浏览器存储。

试卷按页加载，进入听力部分后下载整场录音并在浏览器解密，再使用系统播放器。每场约 19–29 MB，建议使用 Wi-Fi。2026 年 12 月只有听力原文，可自行载入录音。

同一套在线试卷在答题、交卷回看和重练之间可复用最近 6 页及 1 份录音。解密后的媒体只保留在内存中，返回选卷页或换卷时释放。若在其他标签页提交、重置或更新同一份练习，旧页面会提示并返回选卷，重新打开即可读取最新进度。

## 本机开始答题

Mac 上双击 `启动真题练习.command`，或在项目目录运行 `npm start`，打开 [历年真题](http://127.0.0.1:4173/practice.html)。本机服务仅监听 127.0.0.1。原登录页和云端错题本均有「历年真题练习」入口。

1. 选择考试年月，选整卷或文字・語彙、文法、読解、聴解。每个范围独立保存。
2. 默认交卷判分。再次点选同一选项可取消，选其他选项可改答。勾选「逐题判分」后，每题选定即锁定并显示参考答案。
3. 用题号或答题卡跳题。数字键 1–4 作答，左右方向键切题。跨页材料连续显示，点页码可手动翻页。录音按整场播放，可拖动进度条，同一场听力切题时会继续播放。
4. 交卷后可回看每题、打开配套资料、单独重练答错的题目。未答题单独统计。正确率按答对数除以本次总题数计算，不能换算为官方成绩。

## 跨设备续答与错题收录

1. 在两台设备打开练习页，点「登录同步进度与错题」，使用同一个错题本账号。已登录的浏览器会自动同步。首次使用的设备仍需单独解锁原卷。
2. 看到「已同步」后，在另一台设备点「继续」即可恢复最近未完成的练习。整卷和各分项分别保存答案、判分模式、当前题号、标记、交卷状态、听力位置和重练题单。听力播放时约每 5 秒记一次位置，暂停和切到后台也会保存。
3. 「逐题判分」在选错时收录，「交卷判分」只收录交卷时的错误选项。未答题不收录。同一考期同一题只收录一次，保留原错题本已有的手写内容、解析和复习进度。重置练习不会清空错题本。
4. 旧版和未登录时的进度保存在当前站点的浏览器中。登录后，在原浏览器点「导入本机进度」，可把还没有云端记录的练习和其中已判错的题一并导入。已存在或已重置的云端练习会跳过，本机原记录保留。共用设备请先核对账号。
5. 登录后网络中断时，未上传记录按账号在本机排队。联网或重新进入页面时会重试。若两台设备修改了同一份练习，点「选择进度」比较两份记录后再决定。未同步前不要清理站点数据。

已启用补全的账号答错后，Supabase 在错题首次入库时触发云端处理。手机显示「已同步」后即可关页，处理不需要 Mac 在线。Cloudflare Worker 按题号取出对应材料，生成日文题干、原选项、完整阅读原文或听力文本，并逐项给出中文解析。错题本打开时会自动检查待补全的题目。正在编辑的题会等你退出编辑器后再刷新。

答错即触发，识别和生成需要时间。批量交卷会排队。原文缺失、参考答案不一致、服务限流或额度不足时保留原错题和答题记录，云端稍后重试。AI 识别和中文解析可能有误，请以原卷为准。详见[处理流程、预算和运维](docs/practice-materials.md)。

Supabase 保存作答进度和错题文本。独立的 Cloudflare 私有 KV 用另一把密钥加密保存试卷页、听力原文页和少量文字材料。云端处理不使用个人二维码密钥，不发送账号标识、手写笔记、整份 PDF 或录音给模型。笔试 Q1–Q99 沿用原题号，听力 L1–L99 在数据库中使用 101–199，页面显示原听力题号。

## 题库与资料

2017–2026 年共 19 个考期、1,906 题。另附 2016 年两期，总计 21 套、2,120 题。[JLPT 考试统计](https://www.jlpt.jp/statistics/index.html)记载 2020 年 7 月停考。

- 试卷来自本地学习资料，部分是整理版或回忆版。页码对应 PDF 文件页序。2016 年至 2025 年使用本机参考答案，部分排序题按卷面星号位置校正。2025 年 12 月的 35 道题与原错题库的答案一致。
- 2026 年 7 月按所选试卷及听力原文整理，交叉参考 [PassJapanese 的 7 月答案](https://passjapanese.com/ja/blog/jlpt-n1-july-2026-answers)。不同版本的题目和选项顺序可能不同。
- 2026 年 12 月资料含笔试和听力原文。没有随卷提供录音和答案表，参考答案和逐题中文说明按这份试卷的题意整理。听力可读原文或临时载入本机录音。前 40 题可用本机文字卡片切换单题和原卷。
- 其余 20 期带录音。交卷后，资料齐全的考期可查看配套笔试 PDF 或听力原文。各卷判分均使用非官方参考答案。

### 本机资料和静态托管

`papers-local/` 内含私人学习资料，已由 Git 忽略。不要把这个目录或原始试卷放进公开站点的部署产物。未解锁的静态版默认可以配合纸质试卷使用答题卡。点击「选择本机资料夹」，选中已生成的 `papers-local` 或单个考期目录，即可在当前页面读取资料，不会上传。刷新后需重新选择。浏览器需支持目录选择功能。

```text
papers-local/YYYY-MM/
  2.png, 3.png, …    对应原始 PDF 页序的试卷页面
  listening.mp3      整场录音（2026-12 除外）
  notes.pdf          可选的笔试资料
  transcript.pdf     可选的听力原文
  cards.json         可选的手工录入单题，键为 Q1 等，含 stem 和 options
```

更换电脑时请单独保留整个资料夹。只克隆代码不会带上这些内容。手边有相同版本的原始资料时，可用 Python 3.11+、PyMuPDF 和 ffmpeg 生成缺失的考期目录。

```bash
python3 scripts/prepare-papers.py "$HOME/Downloads"
npm start
```

生成脚本按 `scripts/sources.json` 的文件大小和 SHA-256 校对版本，跳过不匹配的考期和已存在的目录，不修改源文件。脚本不会生成手工录入的 `cards.json`。试卷渲染关闭 PDF 批注，避免显示旧答案标记。录音转为单声道 MP3。

`js/data/papers.js` 记录每个考期的分题型答案与页码。每个页码段使用「本段最后一题:起始页-结束页」，笔试和听力分别从 1 开始。答题逻辑、存储、媒体、视图与路由位于 `js/practice/`。

## 技术栈
- GitHub Pages：静态前端托管
- HTML / CSS / Vanilla JavaScript ES Modules
- Supabase Auth：邮箱 + 密码登录、邮件找回密码
- Supabase Postgres：错题与复习进度云端保存
- Supabase RLS 提供用户数据隔离。pg_net 负责提交后的唤醒，pg_cron 负责重试。
- Cloudflare Workers、Workers AI 和独立 KV 负责云端识题与解析。
- Node 内置测试：零第三方测试依赖
- GitHub Actions：语法检查、单元测试通过后自动部署 Pages

## Vanilla JS 架构

应用逻辑不集中在单个脚本，也不通过运行时覆盖函数、全局变量桥接或 clone DOM 替换事件监听器。当前职责划分：

```text
js/
├── main.js                # 应用入口，只负责状态与流程协调
├── cloud-sync.js          # 云端操作去重及账号切换时的过期响应处理
├── practice/              # 真题答题、进度、媒体缓存、解锁与解析
├── constants.js           # 复习间隔、seed版本、Auth UI策略、导入限制等常量
├── utils.js               # 日期、转义、提示、debounce 等通用工具
├── review.js              # 间隔复习与筛选的纯逻辑
├── questions.js           # 题目模型、Supabase row/item 映射
├── validator.js           # JSON 导入规范化与校验
├── io.js                  # JSON 导入读取与导出下载
├── supabase.js            # Supabase client 创建
├── repository.js          # Supabase 数据读写与事务 RPC 调用
├── auth.js                # 登录、注册、退出、找回密码和 session 初始化
├── auth-errors.js         # Supabase Auth 错误 → 中文友好提示
├── password-recovery.js   # 新密码设置流程控制
├── data/
│   ├── base-questions.js
│   ├── option-explanations.js
│   ├── reading-passages.js
│   └── seed-data.js
└── ui/
    ├── auth-view.js       # 登录 / 设置新密码视图切换
    ├── editor.js          # 添加/编辑表单
    ├── events.js          # 静态 DOM 事件绑定
    └── render.js          # 统计、复习区、错题列表和 tab 渲染
```

## 读解文章模型

`読解` 不再把 `context` 当成文章正文。题目模型使用独立字段：

```text
passage  # 完整读解文章正文
context  # 文章摘要 / 要点 / 补充材料
stem     # 问题
```

复习时顺序为：

```text
文章 passage
↓
问题 stem
↓
四个选项
↓
显示解析后才出现文章摘要 context
```

这样不会再用摘要替代文章，也不会在作答前通过摘要泄露答案。

手动录题选择 `読解` 时，会显示“读解文章正文”输入框，并要求填写完整文章。旧 JSON 备份没有 `passage` 仍可正常导入；新备份会保存 `passage`。

2025-12 初始题库中的 7 道读解错题 Q46、53、57、59、61、62、64 已依据原始试卷 PDF 补入完整文章。Q57 / Q59 共用同一篇长文，Q62 / Q64 共用同一篇广告长文。

## CSS 与 CSP

云端错题页使用 `styles.css`，练习页另有独立的 `practice.css`。

WebKit 会给原生下拉框添加 `text-overflow:inherit`。错题页通过 `style-src-attr` 的单个哈希允许这一项。HTTP 回环预览服务单独省略 `upgrade-insecure-requests`，发布版继续保留。

页面和渲染器不使用 `style="..."` 或 `element.style.*`，CSP 已收紧为：

```text
style-src 'self'
```

下拉框箭头使用单个 SVG background，并在明暗主题中显式保持 `background-repeat:no-repeat`。

## Supabase 项目

项目 ref：`flpmblfscgcbrprwwckz`

前端只使用 Supabase publishable key。真正的数据权限由登录状态、Postgres grants 和 RLS 控制。绝不要把 `service_role` / secret key 放进前端或 GitHub 仓库。

### 数据库更新

基础 schema 位于：

```text
supabase/schema.sql
```

依次应用以下增量迁移。

```text
supabase/migrations/20260908_add_reading_passage.sql
supabase/migrations/20260908_persist_reading_passages_in_seed_rpcs.sql
supabase/migrations/20261226171033_sync_practice_progress.sql
supabase/migrations/20261226180509_practice_materials_queue.sql
supabase/migrations/20261226182935_cloud_practice_enrichment.sql
```

现有 Supabase 项目已经应用这些迁移。新建项目时先运行 `schema.sql`，再运行 migrations 目录中的后续迁移。

## 首次题库初始化

初始 `2025-12` 题库使用 `user_seed_state` 和 `initialize_wrong_answers_exam(...)` 保证每个用户只自动初始化一次。当前 seed 版本为 v2，包含完整读解文章。

用户以后主动删除全部 `2025-12` 后，重新登录不会自动恢复；需要手动点击“恢复 2025-12 初始35题”。恢复操作同样会写入完整读解文章。

## Auth 与找回密码

前端注册策略集中在 `AUTH_POLICY`：

```js
registrationEnabled: true
registrationMinPasswordLength: 12
```

登录失败不会直接显示 Supabase 原始英文错误。例如：

```text
Invalid login credentials
↓
邮箱或密码错误，请重新输入。
```

“忘记密码”使用 `resetPasswordForEmail` → `PASSWORD_RECOVERY` → `updateUser({ password })` 完成。

`AUTH_POLICY` 只是前端 UX 策略，服务端最小密码长度、公开注册和 Leaked Password Protection 仍应在 Supabase Dashboard 配置。

## 使用

1. 注册 / 登录；忘记密码时可从登录页发送重置邮件。
2. “今日复习”重新作答并查看解析。
3. `読解` 会先显示完整文章，再显示问题和选项；摘要只在解析后显示。
4. “全部错题”搜索、筛选、编辑和删除。
5. “添加 / 编辑”持续加入未来的新错题；手动录入读解题需填写文章正文，真题错题可直接查看原卷。
6. 云端错题和复习进度写入 Supabase，可跨设备同步。
7. “导出 JSON / 导入 JSON”备份错题与复习记录。真题进度独立同步，不随错题导入而重置。

## 安全与事务设计

- `anon` 无权读取错题与真题进度。`practice_progress` 开启 RLS，仅允许用户读取、创建和修改自己的记录。
- 同一考期同一范围的练习和重练共用一个版本号。`sync_practice_progress` 在事务中检查账号和预期版本，保存进度并收录错题。重置保留版本号，网络重试使用同一请求 ID。
- `supabase/tests/practice.sql` 在事务中创建两个临时用户，验证隔离、判分、并发、重复提交和备份导入后回滚。
- `user_seed_state` 开启 RLS，只允许已认证用户访问自己的状态。
- JSON 导入先在浏览器校验，再通过 `replace_wrong_answers(jsonb)` 事务写入。
- `passage` 最大 100000 字符，并在数据库与前端同时校验。
- 首次初始化和恢复初始题库均使用事务 RPC，并保留 `passage`。
- 两页 CSP 都限制脚本来源，仅允许同源或本机 blob 音频。
- Supabase SDK 使用固定版本 `2.112.4`。
- 前端不保存密码。

## 错题同步和搜索

错题按考期和题号分批读取。编辑只提交题目内容，复习只更新复习字段。搜索使用 Unicode NFKC 规范化并忽略英文字母大小写，支持半角片假名、读解原文及选项解析。同一对象的检索文本会复用，编辑成功后用服务器返回的新对象替换旧对象。

## 间隔复习

- 还需复习：次日再次出现。
- 已掌握：1 → 3 → 7 → 14 → 30 天逐步拉长。

## 测试

本地无需安装第三方 npm 包即可运行：

```bash
npm run check
npm test
```

当前测试覆盖包括：复习算法、题库完整性、CSP、登录错误中文化、找回密码、一次性 seed、事务恢复、select 箭头、读解 `passage` 字段、读解编辑器、文章/摘要分离渲染，以及 7 道初始读解题必须包含完整文章。

## GitHub Pages

部署只复制站点运行文件，从 `paper-media-v1` Release 下载每期独立打包的加密文件，按 `scripts/paper-assets.sha256` 验证后解包并检查文件清单。原始资料、专用链接和密钥不进仓库或部署产物。没有对应密钥的用户仍可使用原有错题本。

维护者可用 `node scripts/package-papers.mjs <仓库外的新目录>` 生成新资料包。密钥文件在本机 `~/.local/share/n1-wrong-answer-site/papers-v1.key`，应单独安全备份。若文件不存在，脚本会生成新密钥，此时生成的资料需使用新的个人链接。重新打包会生成新的随机 IV，需用新版本 Release、校验文件和静态资源路径一同更新。不要把未加密的资料或密钥放到 Release 中。

站点地址：
`https://kai987.github.io/n1-wrong-answer-site/`

## 数据说明

- 問題7 Q41–43 的原始 PDF 选项发生错位，本网站使用后续核对的还原版选项。
- Q46、53、57、59、61、62、64 的读解文章来自上传的 2025-12 N1 问题用纸，并保留试卷中的（中略）与注释结构。
