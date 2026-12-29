# Security and privacy

Do not post credentials, raw terminal output, database files, exported backups or real transcripts in public issues. If GitHub offers **Report a vulnerability** in the repository Security tab, use it for a private report. Otherwise open a minimal issue requesting a private contact channel without exploit details or sensitive data.

Please include the affected version or commit, platform, impact, and a minimal reproduction with synthetic input in a private report.

## Local data

- The desktop app reads local process metadata, terminal output and provider transcript files. Treat all of them as sensitive. Terminal focus may ask for macOS Automation permission.
- Only bind trusted project directories. Agents run with the permissions of the local account and may modify files or contact a provider. Review requests in the original terminal.
- Prompt optimization sends the task and selected context to the configured endpoint. Use a trusted service. Avoid credentials in prompts and project notes.
- The proxy key is stored in Keychain. Backups exclude that key but can include sensitive paths, events, prompts, outputs and session labels.
- Browser preview data stays in localStorage. Use example data when sharing demonstrations.
