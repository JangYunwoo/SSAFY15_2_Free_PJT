// 원래 서울섬 말풍선 + 이름표, 미니게임 주민은 마지막에 "할래? / 다음에" 고르기 (퀘스트는 choices 로 문구를 바꿈)
export default function Dialog({ engine, dialog }) {
  return (
    <div id="dialog">
      <span id="dialogName" style={{ background: dialog.tag }}>{dialog.name}</span>
      <button type="button" id="dialogText" onClick={() => engine.interact()}>{dialog.text}</button>
      {dialog.ask && (
        <div id="dialogChoice">
          {(dialog.choices || ['할래!', '다음에']).map((t, i) => (
            <button key={t} type="button" className={`choice${dialog.pick === i ? ' on' : ''}`}
              onMouseEnter={() => engine.pickChoice(i)} onClick={() => engine.choose(i ? 'no' : 'yes')}>{t}</button>
          ))}
        </div>
      )}
    </div>
  );
}
