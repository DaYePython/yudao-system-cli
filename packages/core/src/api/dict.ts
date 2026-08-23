import { ApiClient } from './http.js'

export interface DictTypeVO {
  id?: number
  name: string
  type: string
  status?: number
  remark?: string
  createTime?: number
}

export interface DictDataVO {
  id?: number
  sort?: number
  label: string
  value: string
  dictType: string
  status?: number
  colorType?: string
  cssClass?: string
  remark?: string
  createTime?: number
}

export interface PageResult<T> {
  list: T[]
  total: number
}

export interface DictApi {
  typePage(params: { pageNo?: number; pageSize?: number; name?: string; type?: string; status?: number }): Promise<PageResult<DictTypeVO>>
  typeSimpleList(): Promise<DictTypeVO[]>
  typeGet(id: number): Promise<DictTypeVO>
  typeCreate(data: DictTypeVO): Promise<number>
  typeUpdate(data: DictTypeVO): Promise<void>
  typeRemove(id: number): Promise<void>
  dataPage(params: {
    pageNo?: number
    pageSize?: number
    label?: string
    dictType?: string
    status?: number
  }): Promise<PageResult<DictDataVO>>
  dataSimpleList(): Promise<DictDataVO[]>
  dataGet(id: number): Promise<DictDataVO>
  dataListByType(dictType: string): Promise<DictDataVO[]>
  dataCreate(data: DictDataVO): Promise<number>
  dataUpdate(data: DictDataVO): Promise<void>
  dataRemove(id: number): Promise<void>
}

export function createDictApi(client: ApiClient): DictApi {
  return {
    async typePage(params) {
      return client.request<PageResult<DictTypeVO>>('/system/dict-type/page', { params })
    },
    async typeSimpleList() {
      return client.request<DictTypeVO[]>('/system/dict-type/simple-list')
    },
    async typeGet(id) {
      return client.request<DictTypeVO>('/system/dict-type/get', { params: { id } })
    },
    async typeCreate(data) {
      return client.request<number>('/system/dict-type/create', { method: 'POST', body: data })
    },
    async typeUpdate(data) {
      return client.request<void>('/system/dict-type/update', { method: 'PUT', body: data })
    },
    async typeRemove(id) {
      return client.request<void>('/system/dict-type/delete', { params: { id }, method: 'DELETE' })
    },
    async dataPage(params) {
      return client.request<PageResult<DictDataVO>>('/system/dict-data/page', { params })
    },
    async dataSimpleList() {
      return client.request<DictDataVO[]>('/system/dict-data/simple-list')
    },
    async dataGet(id) {
      return client.request<DictDataVO>('/system/dict-data/get', { params: { id } })
    },
    async dataListByType(dictType) {
      // 注意：/system/dict-data/type 端点在本后端 404（契约测试实测），改走 page + dictType 过滤；
      // 后端限制 pageSize ≤ 200，超出需翻页
      const first = await client.request<PageResult<DictDataVO>>('/system/dict-data/page', {
        params: { pageNo: 1, pageSize: 200, dictType }
      })
      if (first.total <= 200) return first.list
      const all = [...first.list]
      for (let pageNo = 2; (pageNo - 1) * 200 < first.total; pageNo++) {
        const page = await client.request<PageResult<DictDataVO>>('/system/dict-data/page', {
          params: { pageNo, pageSize: 200, dictType }
        })
        all.push(...page.list)
      }
      return all
    },
    async dataCreate(data) {
      return client.request<number>('/system/dict-data/create', { method: 'POST', body: data })
    },
    async dataUpdate(data) {
      return client.request<void>('/system/dict-data/update', { method: 'PUT', body: data })
    },
    async dataRemove(id) {
      return client.request<void>('/system/dict-data/delete', { params: { id }, method: 'DELETE' })
    }
  }
}
