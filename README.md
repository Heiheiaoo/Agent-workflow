# My Agent Workflow

一套面向真实工程项目（支持**单仓 / 多仓**、兼容 **Antigravity / Codex / Claude Code**）的极简 AI 研发工作流底座。

核心理念：
- **软规则 + 硬门禁**：Git 误操作、全量暂存、隐式切分支、数据库写操作全部下沉到 `PreToolUse` Hook 硬拦截；`SessionStart` 自动注入仓库分支与 dirty 基线快照。
- **按风险分流，拒绝繁文缛节**：小改动走快速路径，普通与复杂任务才建单源任务记录与独立审查，避免无意义的流程负担。
- **双向克制**：编码侧坚持“以后端/契约为准 + 零冗余 + 挑刺终检”；审查侧坚持“diff 优先 + 防过度审查 + 返工复用原会话压低 Token 开销”。
- **入职 10 分钟自举适配**：内置 `workflow-bootstrap` 技能，进新项目自动侦测单/多仓拓扑、技术栈、`git log` 提交规范与真实校验命令，自动裁剪生成贴合新项目的版本。

---

## 新项目快速接入（3 步）

### 第 1 步：拉取并拷贝核心文件到新项目根目录

#### Windows (PowerShell)
```powershell
git clone --depth 1 https://github.com/Heiheiaoo/Agent-workflow.git _wf_tmp
Copy-Item -Path _wf_tmp\AGENTS.md, _wf_tmp\.agents, _wf_tmp\docs -Destination . -Recurse -Force
Remove-Item -Path _wf_tmp -Recurse -Force
```

#### macOS / Linux (Bash)
```bash
git clone --depth 1 https://github.com/Heiheiaoo/Agent-workflow.git _wf_tmp
cp -R _wf_tmp/AGENTS.md _wf_tmp/.agents _wf_tmp/docs .
rm -rf _wf_tmp
```

### 第 2 步：单仓公司项目防污染配置（可选，强烈推荐）

如果新项目是**单个 Git 仓库**且不希望把个人工作流提交进团队仓库，把以下 6 行追加到新项目的 `.git/info/exclude`（仅本机生效，不修改团队 `.gitignore`）：

```gitignore
.agents/
AGENTS.md
docs/changes/
docs/sql/
docs/testing/
docs/reports/
```

> 多仓库工作区（外层根目录本身不是 Git 仓库，子目录各自独立 `.git`）无需此步骤。

### 第 3 步：让 AI 执行自举初始化

在新项目根目录打开对话，发送：

> 运行 `workflow-bootstrap`，扫描当前项目并完成工作流适配。

AI 会只读扫描项目技术栈、包管理器、`git log` 规范与真实校验命令，列出精简适配清单经你确认后自动落位并清理脚手架文件。

---

## 目录结构

```text
.
├── AGENTS.md                                  # 公共安全底线与规则地图
├── .agents/
│   ├── hooks.json                             # PreToolUse + SessionStart 挂载配置
│   ├── hooks/
│   │   ├── command-guard.js                   # 通用硬门禁（Git/DB/MCP/双协议）+ 项目扩展槽位
│   │   ├── session-baseline.js                # 自动识别单仓/多仓的开局基线快照
│   │   └── command-guard.test.js              # 常驻 Node 回归测试
│   ├── reference/                             # 可选：项目长期参考基线（如真实菜单/按钮速查表）
│   ├── rules/
│   │   ├── 00-entry.md                        # 7 类任务分流与基线采集
│   │   ├── 10-requirement-alignment.md        # Anti-Sycophancy 需求审视与 OPEN 门禁
│   │   ├── 20-delivery-process.md             # 风险分流与全生命周期交付流程
│   │   ├── 25-coding-redlines.md              # 安全写入、单源真值、零冗余与挑刺终检
│   │   └── 30-subproject-routing.md           # 多仓库路由与多 Agent 协同（单仓自举时移除）
│   ├── agents/
│   │   ├── requirement-analyst.md             # 只读需求与影响分析 Agent
│   │   ├── integration-reviewer.md            # 对抗性只读集成审查 Agent
│   │   └── developer.template.md              # 多仓专用开发 Agent 样板（单仓自举时移除）
│   └── skills/
│       ├── workflow-bootstrap/SKILL.md        # 新项目自举初始化技能
│       ├── feature/
│       │   ├── SKILL.md                       # 特性与复杂改动交付入口
│       │   ├── resources/verification-matrix.md # 验证矩阵（由自举按实测命令填充）
│       │   └── scripts/
│       │       ├── capture-baseline.js        # 自动识别单/多仓并导出 dirty 基线补丁
│       │       └── check-delivery.js          # 交付前只读核对（基线剥离/告警/白名单命令草稿）
│       ├── bugfix/SKILL.md                    # 缺陷修复入口
│       ├── review/SKILL.md                    # 只读实现审查编排
│       ├── walkthrough/SKILL.md               # 大白话分批核对 diff（防需求做偏 + 顺手学）
│       ├── grill-me/SKILL.md                  # 阻塞发布决策的聚焦访谈
│       └── work-report/SKILL.md               # 周报/半月报/月报聚合生成
└── docs/
    └── templates/
        └── task-record-template.md            # 统一任务记录模板
```

---

## 运行钩子自测

修改 `.agents/hooks/command-guard.js` 后，运行以下单行命令验证（无需安装任何第三方依赖，仅需 Node.js）：

```bash
node .agents/hooks/command-guard.test.js
```
