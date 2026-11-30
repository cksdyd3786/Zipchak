// 취향 질문 (M2-1). 엔진 services/engine/app/weights.json 의 질문과 같은 id·선택지.
// API(GET /questions)가 없을 때 Mock으로 쓴다. 형식은 docs/openapi.yaml QuestionList.
export interface Question {
  id: string
  text: string
  options: { id: string; label: string }[]
}

export const MOCK_QUESTIONS: Question[] = [
  { id: 'deskHours', text: '하루에 책상에 앉아 있는 시간은?', options: [
    { id: 'lt1', label: '1시간 미만' }, { id: '1to4', label: '1~4시간' }, { id: 'gt4', label: '4시간 이상' }] },
  { id: 'guests', text: '친구를 얼마나 자주 초대하나요?', options: [
    { id: 'rare', label: '거의 안 함' }, { id: 'monthly', label: '한 달에 한두 번' }, { id: 'weekly', label: '매주' }] },
  { id: 'sleepSensitivity', text: '잘 때 빛이나 바람에 예민한가요?', options: [
    { id: 'no', label: '아무 데서나 잘 잠' }, { id: 'some', label: '조금 예민함' }, { id: 'yes', label: '많이 예민함' }] },
  { id: 'stuff', text: '수납할 물건의 양은?', options: [
    { id: 'few', label: '적음' }, { id: 'normal', label: '보통' }, { id: 'many', label: '많음' }] },
  { id: 'monitors', text: '모니터는 몇 대 쓰나요?', options: [
    { id: '0', label: '노트북만' }, { id: '1', label: '1대' }, { id: '2plus', label: '2대 이상' }] },
]

export type Answers = Record<string, string>
