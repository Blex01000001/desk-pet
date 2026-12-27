/** The uses a person can choose for an action. */
export type ActionUse = 'idle' | 'click' | 'drag' | 'walk' | 'start' | 'end';

export const ACTION_USES: readonly { use: ActionUse; label: string; detail: string }[] = [
  { use: 'idle', label: '待機', detail: '平常沒做其他事時輪流播放' },
  { use: 'click', label: '點擊', detail: '用左鍵點一下桌寵時播放，有好幾個就隨機挑一個' },
  { use: 'drag', label: '拖曳', detail: '被拖著走時播放，會取代目前的拖曳動作' },
  { use: 'walk', label: '走路', detail: '左右走動時播放，角色要面向右邊，不是的話可以用「設定」裡的「對齊動作」翻轉' },
  { use: 'start', label: '啟動', detail: '桌寵出現時播放一次，從螢幕上方降落到原本的位置，有好幾個就隨機挑一個' },
  { use: 'end', label: '結束', detail: '從選單「結束」或「收起這隻」時播放，起飛後飛出螢幕上方，有好幾個就隨機挑一個' },
];
