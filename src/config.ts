import appConfig from '../app.config.json';

export const APP_NAME = appConfig.name;
export const PRODUCT_TIME_ZONE = 'Asia/Tokyo';
/** Sent by the iOS app each time it comes to the front. */
export const APP_ACTIVE_EVENT = 'kami:active';
/** Sent by the iOS app when a notification is tapped: the page is waiting in takeOpenPath. */
export const APP_OPEN_EVENT = 'kami:open';
