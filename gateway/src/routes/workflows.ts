import { Router } from 'express';
import {
  getApprovedWorkflow,
  listApprovedWorkflows,
} from '../services/workflowRegistry.js';

export function createWorkflowsRouter(): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.status(200).json({
      workflows: listApprovedWorkflows(),
      allowListOnly: true,
    });
  });

  router.get('/:id', (req, res) => {
    const id = req.params.id;
    const workflow = getApprovedWorkflow(id);
    if (!workflow) {
      res.status(404).json({
        error: 'WORKFLOW_NOT_FOUND',
        message: 'Requested workflow is not in the approved allow-list.',
      });
      return;
    }
    res.status(200).json({ workflow });
  });

  return router;
}
