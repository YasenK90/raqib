module.exports = {
    testEnvironment: 'node',
    clearMocks: true,
    collectCoverage: false,
    coverageDirectory: 'coverage',
    testMatch: [
        '**/tests/**/*.test.js'
    ],
    setupFiles: ['<rootDir>/tests/setup.js']
};
