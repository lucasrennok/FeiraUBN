// Informações do evento para qualquer conta logada (participante, empresa, staff).
const express = require('express');
const { asyncHandler } = require('../middleware/http');
const { requireAuth } = require('../middleware/auth');

function createEventRouter({ sessions, eventMap }) {
  const router = express.Router();

  // Planta do evento com a posição dos estandes.
  router.get(
    '/map',
    requireAuth(sessions),
    asyncHandler(async (req, res) => res.json(await eventMap.get()))
  );

  return router;
}

module.exports = { createEventRouter };
