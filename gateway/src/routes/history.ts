import { Router } from 'express';
import { historyStore } from '../services/historyStore.js';
import { requireVisitorSession } from '../services/visitorSession.js';
import type { GenerationMode } from '../types.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_MODES = new Set<GenerationMode>(['t2i', 'i2i', 't2v', 'i2v']);

export function createHistoryRouter(): Router {
  const router = Router();
  router.use(requireVisitorSession);

  router.get('/', (req, res) => {
    const rawType = typeof req.query.type === 'string' ? req.query.type : undefined;
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode : undefined;

    const type = rawType === 'image' || rawType === 'video' ? rawType : undefined;
    const mode = rawMode && VALID_MODES.has(rawMode as GenerationMode)
      ? (rawMode as GenerationMode)
      : undefined;

    const items = historyStore.listPublicHistory({
      visitorId: req.visitorId!,
      type,
      mode,
    });
    res.status(200).json({
      items,
      total: items.length,
    });
  });

  router.delete('/:id', async (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      res.status(400).json({
        error: 'INVALID_HISTORY_ID',
        message: 'Invalid history identifier.',
      });
      return;
    }

    const removed = await historyStore.deleteEntry(id, req.visitorId!);
    if (!removed) {
      res.status(404).json({
        error: 'HISTORY_NOT_FOUND',
        message: 'History item was not found.',
      });
      return;
    }

    res.status(200).json({ deleted: true, id });
  });

  return router;
}
