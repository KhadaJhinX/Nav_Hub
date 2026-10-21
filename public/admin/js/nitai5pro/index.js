; jQuery(function () {
	// 返回开发年份
	function getYears(developmentYear) {
		const date = new Date()
		const newYear = developmentYear !== date.getFullYear() ? developmentYear + ' - ' + date.getFullYear() : developmentYear
		return newYear
	}

	$('#developmentYear').text(getYears(2025))

	// 更新日志渲染
	const $updateDom = $('#update-dom')
	const $isNotice = $('#isNotice')

	$.ajax({
		type: 'GET',
		url: 'https://www.xfabe.com/nitaiv5pro/?logs=1024',
		success: function (response) {
			const { code, msg, data } = response

			if (code !== 200) {
				$updateDom.text(msg)
				return
			}

			const updateVersion = localStorage.getItem('updateVersion')
			const version = data[0].version

			$('#clcikNotice').on('click', function () {
				localStorage.setItem('updateVersion', version)
				$isNotice.css('opacity', '0')
			})
			
			if (updateVersion !== version || !updateVersion) {
				$isNotice.css('opacity', '1')
			}

			$updateDom.html(data.map(item => `
				<div class="card mb-4 shadow-sm border-light">
					<div class="card-header bg-primary text-white">
						<h5 class="card-title">${item.title}</h5>
						<p class="card-text">Version: <strong>${item.version}</strong></p>
					</div>
					<ul class="list-group list-group-flush">
						${item.data.map(entry => `
							<li class="list-group-item d-flex justify-content-between align-items-center">
								<span>${entry}</span>
							</li>
						`).join('')}
					</ul>
				</div>
			`).join(''))
		}
	})

	$('#clearCache').on('click', function () {
		swal({
				title: '确定要清除前台所有缓存吗?',
				text: '清除后将不可恢复',
				icon: 'warning',
				buttons: ['取消', '清除']
			})
			.then(result => {
				if (result) {
					$.ajax({
						type: 'GET',
						url: '/api/config/clearAllCache',
						success: function (response) {
							const { code, msg } = response
							if (code === 404) {
								return swal('暂无缓存', '', 'info')
							}
							swal(msg, '', code === 200 ? 'success' : 'error')
						}
					})
				}
			})
	})

	$('#logInOut').on('click', function () {
		swal({
			title: '确定要退出登录吗?',
			text: '',
			icon: 'warning',
			buttons: ['取消', '退出']
		})
			.then(result => {
				if (result) {
					const currentUrl = window.location.href
					const { search } = new URL(currentUrl)
					
					$.ajax({
						type: 'GET',
						url: '/api/users/logout',
						success: function (response) {
							const { code, msg } = response

							swal(msg, '', code === 200 ? 'success' : 'error')
								.then(() => {
									window.location.href = search ? '/admin/login.html' + search : '/admin/login.html'
								})
						}
					})
				}
			})
	})
})