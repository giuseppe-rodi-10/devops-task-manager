const request = require('supertest');
const { app, pool, redisClient } = require('../server');

afterAll(async () => {
  await pool.end();
  await redisClient.quit();
});

describe('GET /health', () => {
  it('risponde 200 con status healthy', async () => {
    const res = await request(app).get('/health');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.timestamp).toBeDefined();
  });
});
