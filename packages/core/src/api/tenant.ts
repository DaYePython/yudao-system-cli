import { ApiClient } from './http.js'
import type { PageResult } from './dict.js'

/** 租户套餐（v1.2 设计稿 §1.3；page 行与 get 均含 menuIds——A8 已实测） */
export interface TenantPackageVO {
  id: number
  name: string
  status: number
  remark?: string
  menuIds: number[]
  createTime?: number
}

export interface TenantPackageSaveVO {
  id?: number
  name: string
  status: number
  remark?: string
  menuIds: number[]
}

export interface TenantPackageSimpleVO {
  id: number
  name: string
}

export interface TenantPackageApi {
  page(params?: { pageNo?: number; pageSize?: number; name?: string; status?: number }): Promise<PageResult<TenantPackageVO>>
  get(id: number): Promise<TenantPackageVO>
  create(data: TenantPackageSaveVO): Promise<number>
  update(data: TenantPackageSaveVO & { id: number }): Promise<void>
  remove(id: number): Promise<void>
  simpleList(): Promise<TenantPackageSimpleVO[]>
}

export function createTenantPackageApi(client: ApiClient): TenantPackageApi {
  return {
    async page(params = {}) {
      return client.request<PageResult<TenantPackageVO>>('/system/tenant-package/page', {
        params: { pageNo: params.pageNo, pageSize: params.pageSize, name: params.name, status: params.status }
      })
    },
    async get(id) {
      return client.request<TenantPackageVO>('/system/tenant-package/get', { params: { id } })
    },
    async create(data) {
      return client.request<number>('/system/tenant-package/create', { method: 'POST', body: data })
    },
    async update(data) {
      return client.request<void>('/system/tenant-package/update', { method: 'PUT', body: data })
    },
    async remove(id) {
      return client.request<void>('/system/tenant-package/delete', { params: { id }, method: 'DELETE' })
    },
    async simpleList() {
      return client.request<TenantPackageSimpleVO[]>('/system/tenant-package/simple-list')
    }
  }
}

/** 租户（v1.2 设计稿 §1.3；M6 命令组用，M5 先落 API 层） */
export interface TenantVO {
  id: number
  name: string
  contactUserId?: number
  contactName?: string
  contactMobile?: string
  status: number
  websites?: string[]
  packageId: number
  expireTime: number
  accountCount: number
  createTime?: number
}

export interface TenantSaveVO {
  id?: number
  name: string
  contactName?: string
  contactMobile?: string
  status: number
  websites?: string[]
  packageId: number
  expireTime: number
  accountCount: number
  /** 仅创建：后端级联建管理员用户；update 传了也被忽略 */
  username?: string
  password?: string
}

export interface TenantApi {
  page(params?: { pageNo?: number; pageSize?: number; name?: string; status?: number }): Promise<PageResult<TenantVO>>
  get(id: number): Promise<TenantVO>
  create(data: TenantSaveVO): Promise<number>
  update(data: TenantSaveVO & { id: number }): Promise<void>
  remove(id: number): Promise<void>
  simpleList(): Promise<{ id: number; name: string }[]>
  getIdByName(name: string): Promise<number | null>
}

export function createTenantApi(client: ApiClient): TenantApi {
  return {
    async page(params = {}) {
      return client.request<PageResult<TenantVO>>('/system/tenant/page', {
        params: { pageNo: params.pageNo, pageSize: params.pageSize, name: params.name, status: params.status }
      })
    },
    async get(id) {
      return client.request<TenantVO>('/system/tenant/get', { params: { id } })
    },
    async create(data) {
      return client.request<number>('/system/tenant/create', { method: 'POST', body: data })
    },
    async update(data) {
      return client.request<void>('/system/tenant/update', { method: 'PUT', body: data })
    },
    async remove(id) {
      return client.request<void>('/system/tenant/delete', { params: { id }, method: 'DELETE' })
    },
    async simpleList() {
      return client.request<{ id: number; name: string }[]>('/system/tenant/simple-list')
    },
    async getIdByName(name) {
      return client.request<number | null>('/system/tenant/get-id-by-name', { params: { name }, skipAuth: true })
    }
  }
}
