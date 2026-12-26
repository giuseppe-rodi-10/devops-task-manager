const request = require('supertest');
const { app, pool, redisClient, initDatabase } = require('../server');

beforeAll(async () => {
  await initDatabase();
  await pool.query('TRUNCATE TABLE tasks RESTART IDENTITY');
  await redisClient.del('tasks');
});

afterAll(async () => {
  await pool.end();
  await redisClient.quit();
});

describe('POST /tasks + GET /tasks', () => {
  it('crea un task e lo restituisce nella lista', async () => {
    const created = await request(app)
      .post('/tasks')
      .send({ title: 'Scrivere README', description: 'Portfolio repo' });

    expect(created.statusCode).toBe(201);
    expect(created.body.title).toBe('Scrivere README');

    const list = await request(app).get('/tasks');
    expect(list.statusCode).toBe(200);
    expect(list.body.some((t) => t.title === 'Scrivere README')).toBe(true);
  });
});
