// Mensajes con rol user que no escribe el usuario. Orca pega su correo en la terminal con la cabecera «──── From: … (tipo) ────».
// También se descartan las notificaciones <task-notification> y los mensajes de agente de Paseo.
const INJECTED = /^\s*(?:──── From: |<task-notification>|<paseo-system\b)/;

export const injected = (text: string) => INJECTED.test(text);
