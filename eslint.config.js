import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'src/**/*', 'server.ts', 'rust/**/*', 'canary-rust/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
