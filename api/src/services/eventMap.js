// Mapa do evento: imagem da planta (URL definida pelo staff) e a posição de
// cada estande sobre ela (companies.map_x / map_y, de 0 a 1).
const { publicCompany } = require('../routes/serializers');

const MAP_IMAGE_KEY = 'map_image_url';

function eventMapService({ models }) {
  const { Setting, Company } = models;

  async function get() {
    const [setting, companies] = await Promise.all([
      Setting.findByPk(MAP_IMAGE_KEY),
      Company.findAll({ where: { status: 'approved' }, order: [['name', 'ASC']] }),
    ]);
    return { imageUrl: setting ? setting.value : null, stands: companies.map(publicCompany) };
  }

  async function setImage(url) {
    await Setting.upsert({ key: MAP_IMAGE_KEY, value: url || null });
    return get();
  }

  return { get, setImage };
}

module.exports = { eventMapService };
