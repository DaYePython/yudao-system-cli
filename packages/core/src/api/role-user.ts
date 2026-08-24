import { ApiClient } from './http.js'

/** 角色（v1.2 设计稿 §1.3 最小集：simpleList/get/create） */
export interface RoleVO {
  id: number
  name: string
  code?: string
  sort?: number
  status?: number
  type?: number
  remark?: string
  dataScope?: number
  dataScopeDeptIds?: number[]
  createTime?: number
}

export interface RoleSaveVO {
  id?: number
  name: string
  code: string
  sort: number
  status: number
  remark?: string
}

export interface RoleApi {
  simpleList(): Promise<RoleVO[]>
  get(id: number): Promise<RoleVO>
  create(data: RoleSaveVO): Promise<number>
}

export function createRoleApi(client: ApiClient): RoleApi {
  return {
    async simpleList() {
      return client.request<RoleVO[]>('/system/role/simple-list')
    },
    async get(id) {
      return client.request<RoleVO>('/system/role/get', { params: { id } })
    },
    async create(data) {
      return client.request<number>('/system/role/create', { method: 'POST', body: data })
    }
  }
}

/** 用户（最小集：simpleList/page/get/create；create 不收 roleIds——角色分配走 permission） */
export interface UserVO {
  id: number
  username?: string
  nickname?: string
  deptId?: number
  postIds?: number[]
  email?: string
  mobile?: string
  sex?: number
  avatar?: string
  status?: number
  remark?: string
  createTime?: number
}

export interface UserSaveVO {
  id?: number
  username: string
  nickname: string
  password?: string
  deptId?: number
  postIds?: number[]
  email?: string
  mobile?: string
  sex?: number
  avatar?: string
  remark?: string
}

import type { PageResult } from './dict.js'

export interface UserApi {
  simpleList(params?: { deptId?: number }): Promise<Pick<UserVO, 'id' | 'nickname' | 'username'>[]>
  page(params?: { pageNo?: number; pageSize?: number; username?: string; status?: number }): Promise<PageResult<UserVO>>
  get(id: number): Promise<UserVO>
  create(data: UserSaveVO): Promise<number>
}

export function createUserApi(client: ApiClient): UserApi {
  return {
    async simpleList(params = {}) {
      return client.request<Pick<UserVO, 'id' | 'nickname' | 'username'>[]>('/system/user/simple-list', { params })
    },
    async page(params = {}) {
      return client.request<PageResult<UserVO>>('/system/user/page', {
        params: { pageNo: params.pageNo, pageSize: params.pageSize, username: params.username, status: params.status }
      })
    },
    async get(id) {
      return client.request<UserVO>('/system/user/get', { params: { id } })
    },
    async create(data) {
      return client.request<number>('/system/user/create', { method: 'POST', body: data })
    }
  }
}
