# Approved Workflows Directory

Server-side, allow-listed ComfyUI API workflow templates will be stored here in Phases 2 and 3.

Rules:
- Never place user-uploaded or client-supplied workflow JSON here.
- Never modify or delete the user's existing ComfyUI workflows outside this directory.
- Every template must be explicitly registered and parameter-validated in `src/services/workflowRegistry.ts`.
