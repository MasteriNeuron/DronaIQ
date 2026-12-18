module.exports=[46039,e=>{"use strict";var r=e.i(666680);e.s(["f",0,function(e){let t=process.env.CRON_SECRET;if(!t||!e?.startsWith("Bearer "))return!1;let f=Buffer.from(e.slice(7)),s=Buffer.from(t);return f.length===s.length&&(0,r.timingSafeEqual)(f,s)}])}];

//# sourceMappingURL=lib_security_cron_ts_1ufaedavr3cjf._.js.map