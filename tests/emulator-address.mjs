const address = new URL('http://' + (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'));
export const emulatorAddress = {host: address.hostname.replace(/^\[|\]$/g, ''), port: Number(address.port || 80)};
