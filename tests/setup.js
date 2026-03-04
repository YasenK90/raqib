// Load test environment variables before anything else
require('dotenv').config({ path: '.env.example' });

jest.mock('ioredis', () => {
    return jest.fn().mockImplementation(() => {
        return {
            on: jest.fn(),
            get: jest.fn(),
            set: jest.fn(),
            eval: jest.fn(),
            ping: jest.fn().mockResolvedValue('PONG'),
            quit: jest.fn()
        };
    });
});
