import {useEffect,useRef,useState} from 'react';
import { useI18n } from '../i18n.js';

export default function ConstructionEntry({engine}){
  const { t } = useI18n();
  const [busy,setBusy]=useState(false),first=useRef(null);
  const choose=async choice=>{if(busy)return;setBusy(true);try{await engine.constructionChoose(choice);}finally{setBusy(false);}};
  useEffect(()=>{
    first.current?.focus();
    const key=e=>{if(e.code==='Escape'){e.preventDefault();engine.constructionChoose('close');}};
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  },[engine]);
  return <div className="construction-entry-shade"><section className="construction-entry" role="dialog" aria-modal="true" aria-labelledby="construction-entry-title">
    <small>{t('constructionSite')}</small><h2 id="construction-entry-title">{t('constructionHow')}</h2>
    <button ref={first} type="button" disabled={busy} onClick={()=>choose('solo')}><b>{t('constructionSolo')}</b><span>{t('constructionSoloDesc')}</span></button>
    <button type="button" disabled={busy} onClick={()=>choose('team')}><b>{t('constructionTeam')}</b><span>{t('constructionTeamDesc')}</span></button>
    <button type="button" className="btn" disabled={busy} onClick={()=>choose('close')}>{t('constructionBack')}</button>
  </section></div>;
}
