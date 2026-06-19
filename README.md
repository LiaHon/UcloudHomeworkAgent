# BUPT uCloud Assignment Agent

This is an Experiment 2 "Bring Your Own Agent" project. It builds a single-purpose local agent that opens the BUPT uCloud teaching platform, lists current assignments, sorts them by due date, uploads a selected file to a matching assignment, and submits only after explicit confirmation.

## Why This Fits Experiment 2

- Single-purpose agent: BUPT assignment management.
- Tool use: browser navigation, assignment extraction, file upload, screenshot logging, and confirmed submission.
- Context integration: a local function-calling style tool registry bridges the agent loop with Playwright and the local filesystem.
- Vibe coding constraint: AI-generated boilerplate is recorded in `prompts/development_prompts.md`.

## Setup

```bash
npm install
npx playwright install chromium
```

Do not put your password in this project. The first login is manual.

## First Login

```bash
npm run login
```

The browser opens `https://ucloud.bupt.edu.cn/#/`, clicks `进入云邮` when possible, and waits for you to finish login manually. After login, press Enter in the terminal. The session is saved to `.auth/ucloud-state.json`, which is ignored by Git.

## List Assignments

```bash
npm run list
npm run list -- --course "操作系统原理"
```

The agent extracts assignment-like items, sorts them by deadline, saves a screenshot under `reports/screenshots`, and prints a numbered list.

Course names are resolved exactly the same way as the reference userscript: the agent fetches the student's current course list, queries each course's assignment list, and matches by assignment `activityId`.

The optional `--course` filter is applied after exact backend course resolution. For example, `--course "操作系统"` shows assignments whose resolved course name contains `操作系统`.

If the page opens but no assignments are detected, run:

```bash
npm run debug
```

This saves visible page text and a screenshot for selector debugging. The generated debug text is ignored by Git because it may include private course information.

## Upload and Confirm Submit

```bash
npm run upload -- --assignment "Experiment 2" --file "/absolute/path/to/your/file.pdf"
```

Optional filters:

```bash
npm run upload -- --course "软件工程" --assignment "Experiment 2" --file "/absolute/path/to/your/file.pdf"
```

Before clicking the final submit button, the agent prints the matched assignment and file path. Type `yes` to submit. Any other input stops before final submission.

## AI Agent Mode

The AI layer uses an OpenAI-compatible Chat Completions endpoint. The model only chooses deterministic local tools; uCloud facts and actions still come from Playwright and authenticated uCloud APIs.

Configure `.env`:

```bash
AI_API_KEY=your_key
AI_MODEL=gpt-4.1-mini
AI_API_BASE_URL=https://api.openai.com/v1
AI_CHAT_COMPLETIONS_PATH=/chat/completions
AI_AUTH_HEADER=Authorization
AI_AUTH_SCHEME=Bearer
AI_EXTRA_HEADERS={}
```

For a third-party OpenAI-compatible provider, change the entrypoint:

```bash
AI_API_BASE_URL=https://your-provider.example/v1
AI_CHAT_COMPLETIONS_PATH=/chat/completions
AI_MODEL=your-model-name
AI_API_KEY=your_provider_key
```

Run:

```bash
npm run agent
npm run agent -- "列出当前待提交作业，按截止时间排序"
npm run agent -- "只显示操作系统原理这门课的作业"
npm run agent -- "把 /absolute/path/report.pdf 上传到实验二，提交前让我确认"
```

Running `npm run agent` without a quoted request starts an interactive chat session. Type `exit`, `quit`, or `退出` to stop.

The model is not allowed to call the final submit tool. After upload, the local program asks for terminal confirmation and submits only if you type `yes`.

## Safety Notes

- The agent never stores credentials in code.
- Captcha and MFA must be completed manually.
- Final submission requires terminal confirmation.
- If the platform layout changes, update `config/selectors.json`.
- Course names are resolved through uCloud APIs by matching assignment IDs against each course's assignment list, not by keyword guessing.

## Recommended Screenshots For Report

1. Assignment list sorted by due date.
2. The agent terminal output showing matched assignment.
3. File upload page after upload.
4. Final success page after confirmed submission.
