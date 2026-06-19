# Development Prompts Used

These are the AI prompts used to scaffold the agent, included for Experiment 2 traceability.

## Boilerplate Prompt

Create a Node.js Playwright agent for BUPT uCloud. It should open `https://ucloud.bupt.edu.cn/#/`, click `进入云邮`, preserve browser storage state after manual login, and expose local tools for listing assignments, uploading a file, and submitting only after confirmation. Keep selectors configurable in JSON and never store credentials.

## Tool Design Prompt

Design a function-calling style tool registry for an assignment-management agent. Tools should include `login`, `list_assignments`, `upload_assignment_file`, and `submit_assignment`. Each tool needs a schema-like argument contract, a safety description, and a deterministic handler.

## Debugging Prompt

The target teaching platform may use dynamic DOM rendering and Chinese UI labels. Make the Playwright selectors resilient by combining configured selectors, text locators, role locators, and a fallback that extracts assignment-looking text blocks containing due-date patterns.
