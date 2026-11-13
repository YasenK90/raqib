// Ambient declarations for untyped CommonJS vendors. Without these, tsc
// follows the require() into node_modules' untyped JS and type-checks it.
declare module 'nodemailer';
declare module 'form-data';
