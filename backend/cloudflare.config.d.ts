import * as entrypoint from './src/index.ts';
declare const _default: {
    readonly worker: {
        readonly name: "backend";
        readonly compatibilityDate: "2026-12-13";
        readonly observability: {
            readonly enabled: true;
            readonly logs: {
                readonly enabled: true;
                readonly headSamplingRate: 1;
            };
            readonly traces: {
                readonly enabled: true;
                readonly headSamplingRate: 0.1;
            };
        };
        readonly entrypoint: typeof entrypoint;
        readonly env: {
            DB: import("cf/config").D1Binding;
            RP_NAME: import("cf/config").TextBinding<"WaskitAdolan Mini-ERP">;
            RP_ID: import("cf/config").TextBinding<"">;
            GOOGLE_CLIENT_ID: import("cf/config").SecretBinding;
            GOOGLE_CLIENT_SECRET: import("cf/config").SecretBinding;
            JWT_SECRET: import("cf/config").SecretBinding;
            COOKIE_SECRET: import("cf/config").SecretBinding;
            ENCRYPTION_KEY: import("cf/config").SecretBinding;
        };
    };
};
export default _default;
