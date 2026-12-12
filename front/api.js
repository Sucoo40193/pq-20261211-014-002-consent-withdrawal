export class RequestFailure extends Error {
  constructor(response, result) {
    super(result.message);
    this.status = response.status;
    this.code = result.code;
    this.details = result.details;
  }
}

export async function request(address, options) {
  const response = await fetch('/api/' + address, options);
  const data = await response.json();
  if (!response.ok) throw new RequestFailure(response, data);
  return data;
}

export function command(action, id, input) {
  return request('draft/' + action, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-edit': id},
    body: JSON.stringify(input),
  });
}

// 权益变更等独立办理入口：办理编号通过 x-edit 幂等落库，回执未到时可用同一编号重新确认。
export function commandAt(address, id, input) {
  return request(address, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-edit': id},
    body: JSON.stringify(input),
  });
}
