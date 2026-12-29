// Who is seen working with their hands (systems/work.js): the action a soldier is casting to the kind of work others see. Nothing here changes a rule.
import { GATHER_ID } from './economy-data.js';
import { BUILD_ID, REPAIR_ID } from './construction-data.js';

/** Kinds of work as they go over the wire. */
export const WORK = { mine: 1, build: 2 };
export const WORK_KINDS = { [WORK.mine]: 'mine', [WORK.build]: 'build' };
/** Action being cast -> kind of work. */
export const WORK_OF = { [GATHER_ID]: WORK.mine, [BUILD_ID]: WORK.build, [REPAIR_ID]: WORK.build };   // a repair is welded like a site
