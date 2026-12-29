# Verification checklist

Run the [contributor checks](../CONTRIBUTING.md) from a clean checkout.

- [ ] The browser preview starts with examples. It cannot dispatch a real agent.
- [ ] A fresh desktop library starts empty. Create a project, add a second root and change the default.
- [ ] Save a title-only task, edit Markdown and complete it without invoking a provider.
- [ ] Link a conversation to two tasks, reload and unlink one. The other reference remains visible.
- [ ] Confirm that a failed prompt save prevents dispatch and that a run uses the selected workspace.
- [ ] Review the tests for missing completion evidence, parallel runs, rejected proposals and legacy imports.
- [ ] Check narrow and desktop layouts, keyboard navigation and dark appearance.
- [ ] Build the macOS bundle and verify it opens on a test machine.

Live CLI execution, model billing, terminal permissions, real approval flows, overload recovery and distribution signing require separate validation. Passing the default tests makes no claim about these integrations.
