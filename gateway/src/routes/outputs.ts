import { Router, type Request, type Response } from 'express';
import { fetchComfyOutputBytes } from '../services/comfyClient.js';
import { historyStore } from '../services/historyStore.js';
import { requireVisitorSession } from '../services/visitorSession.js';
import { logger } from '../utils/logger.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createOutputsRouter(): Router {
  const router = Router();
  router.use(requireVisitorSession);

  const serveOutput = async (
    outputId: string,
    asDownload: boolean,
    req: Request,
    res: Response
  ) => {
    if (!UUID_RE.test(outputId)) {
      res.status(400).json({
        error: 'INVALID_OUTPUT_ID',
        message: 'Invalid output identifier.',
      });
      return;
    }

    const ref = historyStore.resolveOutputRef(outputId, req.visitorId!);
    if (!ref) {
      res.status(404).json({
        error: 'OUTPUT_NOT_FOUND',
        message: 'Requested output asset was not found.',
      });
      return;
    }

    try {
      const { buffer, contentType } = await fetchComfyOutputBytes({
        filename: ref.filename,
        subfolder: ref.subfolder,
        type: ref.type,
      });

      const totalLength = buffer.byteLength;
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader(
        'Cache-Control',
        asDownload ? 'no-store' : 'private, max-age=3600'
      );
      res.setHeader(
        'Content-Disposition',
        asDownload
          ? `attachment; filename="${ref.downloadName}"`
          : `inline; filename="${ref.downloadName}"`
      );

      // Support HTTP Range requests for smooth HTML5 video playback and seeking
      const rangeHeader = req.headers.range;
      if (!asDownload && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
        const parts = rangeHeader.replace(/^bytes=/, '').split('-');
        const startStr = parts[0] ?? '';
        const endStr = parts[1] ?? '';
        const start = startStr ? Number.parseInt(startStr, 10) : 0;
        const end = endStr ? Number.parseInt(endStr, 10) : totalLength - 1;

        if (
          !Number.isInteger(start) ||
          !Number.isInteger(end) ||
          start < 0 ||
          end >= totalLength ||
          start > end
        ) {
          res.setHeader('Content-Range', `bytes */${totalLength}`);
          res.status(416).end();
          return;
        }

        const chunk = buffer.subarray(start, end + 1);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
        res.setHeader('Content-Length', String(chunk.byteLength));
        res.status(206).send(chunk);
        return;
      }

      res.setHeader('Content-Length', String(totalLength));
      res.status(200).send(buffer);
    } catch (err) {
      logger.warn('Output proxy fetch failed', {
        outputId,
        reason: err instanceof Error ? err.message : 'proxy error',
      });
      res.status(502).json({
        error: 'OUTPUT_UNAVAILABLE',
        message: 'Could not retrieve output media from the local engine.',
      });
    }
  };

  router.get('/:outputId', (req, res) => {
    void serveOutput(req.params.outputId, false, req, res);
  });

  router.get('/:outputId/download', (req, res) => {
    void serveOutput(req.params.outputId, true, req, res);
  });

  return router;
}
