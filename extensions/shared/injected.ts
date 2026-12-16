// Mensajes con rol user que no escribe el usuario. Orca pega su correo en la terminal con la cabecera «──── From: … (tipo) ────».
// También se descartan las notificaciones <task-notification>, los mensajes de agente de Paseo y el despertar de un hilo hijo de T3 Code.
const INJECTED = /^\s*(?:──── From: |<task-notification>|<paseo-system\b|Delegated task )/;

export const injected = (text: string) => INJECTED.test(text);
