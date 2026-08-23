import { ApiClient } from './http.js'
import type { PageResult } from './dict.js'

export interface ConfigVO {
  id?: number
  category?: string
  name?: string
  key: string
  value: string
  type?: number
  visible?: boolean
  remark?: string
  createTime?: number
}

export interface ConfigApi {
  page(params: { pageNo?: number; pageSize?: number; name?: string; key?: string; type?: number }): Promise<PageResult<ConfigVO>>
  get(id: number): Promise<ConfigVO>
  getValueByKey(key: string): Promise<string>
  create(data: ConfigVO): Promise<number>
  update(data: ConfigVO): Promise<void>
  remove(id: number): Promise<void>
}

export function createConfigApi(client: ApiClient): ConfigApi {
  return {
    async page(params) {
      return client.request<PageResult<ConfigVO>>('/infra/config/page', { params })
    },
    async get(id) {
      return client.request<ConfigVO>('/infra/config/get', { params: { id } })
    },
    async getValueByKey(key) {
      return client.request<string>('/infra/config/get-value-by-key', { params: { key } })
    },
    async create(data) {
      return client.request<number>('/infra/config/create', { method: 'POST', body: data })
    },
    async update(data) {
      return client.request<void>('/infra/config/update', { method: 'PUT', body: data })
    },
    async remove(id) {
      return client.request<void>('/infra/config/delete', { params: { id }, method: 'DELETE' })
    }
  }
}
