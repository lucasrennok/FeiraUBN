// Erros HTTP, wrapper de handlers async e validação com zod.
const { ZodError } = require('zod');

class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function parse(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    throw new HttpError(400, 'validation_error', 'Dados inválidos', {
      fields: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return result.data;
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.code, message: err.message, ...err.extra });
  }
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'validation_error', fields: err.issues });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'invalid_json', message: 'JSON inválido' });
  }
  if (err && err.name === 'SequelizeUniqueConstraintError') {
    return res.status(409).json({ error: 'conflict', message: 'Registro duplicado' });
  }
  // eslint-disable-next-line no-console
  console.error(err);
  return res.status(500).json({ error: 'internal_error', message: 'Erro interno' });
}

module.exports = { HttpError, asyncHandler, parse, errorHandler };
