import { svg } from "lit";

export {
  mdiAlarm,
  mdiCalendarBlank,
  mdiCalendarToday,
  mdiCheck,
  mdiChevronLeft,
  mdiChevronRight,
  mdiClockOutline,
  mdiClose,
  mdiDelete,
  mdiDragHorizontalVariant,
  mdiDotsHorizontal,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiFlag,
  mdiFlagOutline,
  mdiContentCopy,
  mdiFilterVariant,
  mdiFormatListBulleted,
  mdiInformationOutline,
  mdiLinkVariant,
  mdiMagnify,
  mdiMapMarker,
  mdiPencil,
  mdiPlus,
  mdiPlusCircle,
  mdiPound,
  mdiRepeat,
  mdiTrayFull,
  mdiViewAgenda,
  mdiViewColumn,
} from "@mdi/js";

/** Render an MDI path as an inline SVG icon. */
export const icon = (path: string, cls = "icon") =>
  svg`<svg class=${cls} viewBox="0 0 24 24" aria-hidden="true"><path d=${path}></path></svg>`;
