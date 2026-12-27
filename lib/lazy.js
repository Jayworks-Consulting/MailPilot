// The mail libraries are the slowest part of starting MailPilot, so each is loaded the first time it is needed.
import { createRequire } from 'node:module';
const load = createRequire(import.meta.url);

export const nodemailer = () => load('nodemailer');
export const MailComposer = () => load('nodemailer/lib/mail-composer/index.js');
export const ImapFlow = () => load('imapflow').ImapFlow;
export const simpleParser = (...args) => load('mailparser').simpleParser(...args);
export const ses = () => load('@aws-sdk/client-sesv2');
