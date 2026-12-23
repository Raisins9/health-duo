import type { EntryMode, ParseIntentType } from '../schema/types';

export function detectUnauthorizedPartnerEdit(text: string): boolean {
  const partnerRef = /(老婆|老公|媳妇|太太|伴侣|苏晴|她|他)/;
  const editVerb = /(改|修改|更新|记录|删|删除|写成|改成|调成|帮.{0,3}记|把.{0,6}(体重|步数|喝水|运动|尿酸|血压))/;
  return partnerRef.test(text) && editVerb.test(text) && !/一起|共同|陪/.test(text);
}

export function detectModifyIntent(text: string): boolean {
  return /(刚刚说错了|说错了|记错了|写错了|输错了|改成|改为|应该是|更正|修改为|其实体重是|其实是)/.test(text);
}

export function detectWaterEntryMode(text: string): EntryMode {
  if (/(总共|一共|累计|合计|全天|今天喝了)/.test(text) && !/(又喝|再喝|刚喝|刚刚喝)/.test(text)) {
    return 'cumulative';
  }
  if (/(又喝|再喝|刚喝|刚刚喝|刚又|喝了一杯|\+|加)/.test(text)) {
    return 'incremental';
  }
  // Default plain "喝水两升" / "喝了2升水" as cumulative daily total if >= 1000ml handled in ruleParser
  return 'incremental';
}

export function classifyIntent(text: string): ParseIntentType {
  if (detectUnauthorizedPartnerEdit(text)) {
    return 'unauthorized_partner_edit';
  }
  if (detectModifyIntent(text)) {
    return 'modify_last';
  }
  return 'create';
}
