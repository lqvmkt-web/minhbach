export const APP_CONFIG = {
    TITLE: import.meta.env.VITE_APP_TITLE || 'Billiards App',
    BANK: {
        BANK_ID: import.meta.env.VITE_BANK_ID || 'MBBank',
        ACCOUNT_NO: import.meta.env.VITE_BANK_ACCOUNT_NO || '0000',
        ACCOUNT_NAME: import.meta.env.VITE_BANK_ACCOUNT_NAME || 'DEMO',
        TEMPLATE: import.meta.env.VITE_BANK_TEMPLATE || 'compact'
    }
};
